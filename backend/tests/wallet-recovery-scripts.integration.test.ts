import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import { installWalletConsistencyGuard } from './wallet-guard-fixture';

// Operator recovery scripts (recover-from-transactions, backfill-ebook-transactions), run as real
// subprocesses with --apply against a local disposable database. Every scenario asserts
// Wallet == SUM(BalanceLog) afterwards and that a rerun changes nothing.
// The backfill reads orders from a second local database (BACK_EBOOK_DB_URL derived from the
// COPRODUCTION one with another database name, created and dropped here).
const url = process.env.COPRODUCTION_TEST_DATABASE_URL;
if (
  url &&
  !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)
) {
  throw new Error('Tests require a local isolated database');
}
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const migrationSql = readFileSync(
  resolve(
    import.meta.dir,
    '../prisma/migrations/20261031130000_balance_log_drives_wallet/migration.sql',
  ),
  'utf8',
);
const guardRe =
  /-- wallet-ledger-divergence-guard:begin[\s\S]*?-- wallet-ledger-divergence-guard:end/;
const backendDir = resolve(import.meta.dir, '..');
const dbName = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : '';
const ebookDbName = `ebook_src_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
const ebookUrl = (() => {
  if (!url) return '';
  const u = new URL(url);
  u.pathname = `/${ebookDbName}`;
  return u.toString();
})();
const tmp = mkdtempSync(join(tmpdir(), 'wallet-recovery-'));

const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 120000);

const script = (
  file: string,
  args: string[],
  env: Record<string, string> = {},
) => {
  const out = Bun.spawnSync(['bun', `scripts/${file}`, ...args], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: url!, ...env },
  });
  return {
    code: out.exitCode,
    out: `${out.stdout.toString()}${out.stderr.toString()}`,
  };
};

const newUser = (extra: Record<string, unknown> = {}) =>
  db!.user.create({
    data: {
      email: `${crypto.randomUUID()}@local.test`,
      name: 'Recovery target',
      password: 'x',
      role: 'USER',
      ...extra,
    },
  });
const fund = (userId: string, balanceDelta: string, lockedDelta = '0') =>
  db!.balanceLog.create({
    data: { userId, action: 'SEED', source: 'TEST', balanceDelta, lockedDelta },
  });
/** Asserts Wallet == SUM(BalanceLog) and returns [balance, locked]. */
const expectConsistent = async (userId: string) => {
  const w = await db!.wallet.findUniqueOrThrow({ where: { userId } });
  const sums = await db!.balanceLog.aggregate({
    where: { userId },
    _sum: { balanceDelta: true, lockedDelta: true },
  });
  expect(w.balance.toFixed(2)).toBe(
    new Prisma.Decimal(sums._sum.balanceDelta ?? 0).toFixed(2),
  );
  expect(w.lockedBalance.toFixed(2)).toBe(
    new Prisma.Decimal(sums._sum.lockedDelta ?? 0).toFixed(2),
  );
  return [w.balance.toFixed(2), w.lockedBalance.toFixed(2)];
};
const logCount = (userId: string) =>
  db!.balanceLog.count({ where: { userId } });
const adminUrl = () => {
  const u = new URL(url!);
  u.pathname = '/postgres';
  return u.toString();
};

beforeAll(async () => {
  if (!url) return;
  const pg = new Client({ connectionString: url });
  await pg.connect();
  try {
    await pg.query(migrationSql.replace(guardRe, ''));
    await installWalletConsistencyGuard(pg);
  } finally {
    await pg.end();
  }
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${ebookDbName}"`);
  } finally {
    await admin.end();
  }
  const src = new Client({ connectionString: ebookUrl });
  await src.connect();
  try {
    await src.query(`
      CREATE TABLE "User" (id serial PRIMARY KEY, email text, cpf text);
      CREATE TABLE "Book" (id serial PRIMARY KEY, "createdById" int);
      CREATE TABLE "Order" (
        id serial PRIMARY KEY, "orderNumber" text, "totalAmount" numeric,
        "paymentMethod" text, notes text, "createdAt" timestamp DEFAULT now(),
        "updatedAt" timestamp DEFAULT now(), "userId" int, status text,
        "paymentStatus" text, store text);
      CREATE TABLE "OrderItem" (id serial PRIMARY KEY, "orderId" int, "bookId" int);
    `);
  } finally {
    await src.end();
  }
});
afterAll(async () => {
  rmSync(tmp, { recursive: true, force: true });
  await db?.$disconnect();
  if (!url) return;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${ebookDbName}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
});

// --- recover-from-transactions (reviewed balances file) ---------------------------------------

const recover = (balances: unknown[], extra: string[] = []) => {
  const file = join(tmp, `${crypto.randomUUID()}.json`);
  writeFileSync(file, JSON.stringify(balances));
  return script('recover-from-transactions.ts', [
    `--database-name=${dbName}`,
    `--balances-file=${file}`,
    ...extra,
  ]);
};

run('recovery dry run writes nothing', async () => {
  const user = await newUser();
  await fund(user.id, '10');
  const res = recover([
    {
      userId: user.id,
      expectedBalance: '10.00',
      expectedLockedBalance: '0.00',
      balance: '25.00',
      lockedBalance: '0.00',
    },
  ]);
  expect(res.code).toBe(0);
  expect(await expectConsistent(user.id)).toEqual(['10.00', '0.00']);
  expect(await logCount(user.id)).toBe(1);
});

run(
  'recovery applies a reviewed balance as a log difference and is idempotent',
  async () => {
    const user = await newUser();
    await fund(user.id, '10', '3');
    const row = {
      userId: user.id,
      expectedBalance: '10.00',
      expectedLockedBalance: '3.00',
      balance: '25.50',
      lockedBalance: '1.00',
    };
    const first = recover([row], ['--apply']);
    expect(first.code).toBe(0);
    expect(await expectConsistent(user.id)).toEqual(['25.50', '1.00']);
    expect(await logCount(user.id)).toBe(2);
    const adjustment = await db!.balanceLog.findFirstOrThrow({
      where: { userId: user.id, source: 'LOCAL_RECOVERY' },
    });
    expect(adjustment.balanceDelta.toFixed(2)).toBe('15.50');
    expect(adjustment.lockedDelta.toFixed(2)).toBe('-2.00');
    // Rerun: wallet already holds the reviewed values, so nothing is logged.
    const second = recover([row], ['--apply']);
    expect(second.code).toBe(0);
    expect(await expectConsistent(user.id)).toEqual(['25.50', '1.00']);
    expect(await logCount(user.id)).toBe(2);
  },
);

run(
  'recovery creates the wallet for a user without one via the log',
  async () => {
    const user = await newUser();
    expect(
      await db!.wallet.findUnique({ where: { userId: user.id } }),
    ).toBeNull();
    const row = {
      userId: user.id,
      expectedBalance: '0.00',
      expectedLockedBalance: '0.00',
      balance: '7.00',
      lockedBalance: '0.00',
    };
    expect(recover([row], ['--apply']).code).toBe(0);
    expect(await expectConsistent(user.id)).toEqual(['7.00', '0.00']);
    expect(recover([row], ['--apply']).code).toBe(0);
    expect(await expectConsistent(user.id)).toEqual(['7.00', '0.00']);
    expect(await logCount(user.id)).toBe(1);
  },
);

run(
  'recovery rejects a stale expected balance and writes nothing',
  async () => {
    const user = await newUser();
    await fund(user.id, '10');
    const res = recover(
      [
        {
          userId: user.id,
          expectedBalance: '99.00', // wallet really holds 10.00
          expectedLockedBalance: '0.00',
          balance: '50.00',
          lockedBalance: '0.00',
        },
      ],
      ['--apply'],
    );
    expect(res.code).not.toBe(0);
    expect(res.out).toContain('Saldo atual diverge');
    expect(await expectConsistent(user.id)).toEqual(['10.00', '0.00']);
    expect(await logCount(user.id)).toBe(1);
  },
);

run(
  'recovery refuses a database name that differs from DATABASE_URL',
  async () => {
    const res = script('recover-from-transactions.ts', [
      '--database-name=some_other_database',
      '--apply',
    ]);
    expect(res.code).not.toBe(0);
    expect(res.out).toContain('Banco esperado');
  },
);

// --- backfill-ebook-transactions ----------------------------------------------------------------

const runBackfill = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 120000);

const seedOrder = async (orderNumber: string, total: string, notes: string) => {
  const src = new Client({ connectionString: ebookUrl });
  await src.connect();
  try {
    await src.query(
      `INSERT INTO "Order" ("orderNumber","totalAmount","paymentMethod",notes,status,"paymentStatus",store)
       VALUES ($1,$2,'pix',$3,'paid','paid','ebook')`,
      [orderNumber, total, notes],
    );
  } finally {
    await src.end();
  }
};
const backfill = (ebookUserId: string) =>
  script('backfill-ebook-transactions.ts', [], {
    BACK_EBOOK_DB_URL: ebookUrl,
    EBOOK_ID: ebookUserId,
  });

runBackfill(
  'backfill credits the author wallet through the log and does not duplicate on rerun',
  async () => {
    const cpf = String(Math.floor(Math.random() * 1e11)).padStart(11, '0');
    const author = await newUser({ cpf });
    const orderNumber = `ORD-${crypto.randomUUID()}`;
    await seedOrder(orderNumber, '100.00', `[CPF_DONO:${cpf}]`);

    const first = backfill(author.id);
    expect(first.out).toContain('Criadas:  1');
    expect(first.out).toContain('Erros:    0');
    expect(await expectConsistent(author.id)).toEqual(['91.00', '0.00']);
    expect(await logCount(author.id)).toBe(1);
    const log = await db!.balanceLog.findFirstOrThrow({
      where: { userId: author.id },
    });
    expect(log.source).toBe('EBOOK_BACKFILL');
    expect(log.transactionId).not.toBeNull();

    const second = backfill(author.id);
    expect(second.out).toContain('Criadas:  0');
    expect(second.out).toContain('Ignoradas (já existiam): 1');
    expect(await expectConsistent(author.id)).toEqual(['91.00', '0.00']);
    expect(await logCount(author.id)).toBe(1);
    expect(
      await db!.transaction.count({
        where: { description: { contains: orderNumber } },
      }),
    ).toBe(1);
  },
);

runBackfill(
  'backfill credits the generic ebook account when the author has no account',
  async () => {
    const generic = crypto.randomUUID();
    const orderNumber = `ORD-${crypto.randomUUID()}`;
    await seedOrder(orderNumber, '50.00', 'sem cpf');
    const first = backfill(generic);
    expect(first.out).toContain('Erros:    0');
    expect(await expectConsistent(generic)).toEqual(['45.50', '0.00']);
    backfill(generic);
    expect(await expectConsistent(generic)).toEqual(['45.50', '0.00']);
    expect(await logCount(generic)).toBe(1);
  },
);
