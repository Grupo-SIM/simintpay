import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import { installWalletConsistencyGuard } from './wallet-guard-fixture';
import { PrismaWithdrawRepository } from '../src/infrastructure/database/repositories/prisma-withdraw.repository';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { initializePlatformTaxasCache } from '../src/modules/platform-taxas/platform-taxas.store';
import { applyWalletEntry } from '../src/modules/wallet-ledger/wallet-ledger';
import { AdminController } from '../src/presentation/controllers/admin.controller';

// Batch B follow-up (bulk approval and recalculation tools). Local disposable Postgres only
// (COPRODUCTION_TEST_DATABASE_URL, db push applied). Every scenario asserts Wallet == SUM(BalanceLog)
// after an operator tool that now only inserts log rows.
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

const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 60000);
const prismaService = db as never;

/** Admin controller restricted to the prisma-only code paths exercised here. */
const controller = (): any => {
  const c = Object.create(AdminController.prototype);
  c.prisma = db;
  return c;
};

const newUser = (extra: Record<string, unknown> = {}) =>
  db!.user.create({
    data: {
      email: `${crypto.randomUUID()}@local.test`,
      name: 'Operator target',
      password: 'x',
      role: 'USER',
      ...extra,
    },
  });
const fund = (userId: string, balanceDelta: string, lockedDelta = '0') =>
  db!.balanceLog.create({
    data: {
      userId,
      action: 'SEED',
      source: 'TEST',
      balanceDelta,
      lockedDelta,
    },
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
/** Exclusive platform (one owner, one tag) so the maintenance guards pass. */
const newPlatform = async (tag: string) => {
  const owner = await newUser({ isCompany: true });
  await db!.platform.deleteMany({ where: { tag } }); // reruns on a reused database
  const platform = await db!.platform.create({
    data: { tag, name: tag, ownerUserId: owner.id },
  });
  await initializePlatformRegistryCache(db as never);
  return { owner, platform };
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
  await initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as never);
});
afterAll(async () => {
  await db?.$disconnect();
});

// --- bulk withdrawal completion ---------------------------------------------------------------

const pendingWithdrawal = (userId: string, gross: number) =>
  new PrismaWithdrawRepository(prismaService).createWithWalletLock({
    userId,
    amount: gross - 2,
    grossAmount: gross,
    fee: 2,
    pixKey: 'pix@local.test',
    platform: null,
    amountToLock: gross,
  });

run(
  'bulk approval settles several pending withdrawals and only flips APPROVED ones',
  async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    await fund(a.id, '100');
    await fund(b.id, '80');
    await fund(c.id, '50', '20'); // 20 already debited-and-locked by an approved request
    await pendingWithdrawal(a.id, 60);
    await pendingWithdrawal(b.id, 80);
    const approved = await db!.withdrawRequest.create({
      data: {
        userId: c.id,
        amount: 18,
        grossAmount: 20,
        fee: 2,
        pixKey: 'pix@local.test',
        status: 'APPROVED',
      },
    });
    const result = await controller().approveAllWithdrawals();
    expect(result.success).toBe(true);
    expect(await expectConsistent(a.id)).toEqual(['40.00', '0.00']);
    expect(await expectConsistent(b.id)).toEqual(['0.00', '0.00']);
    // APPROVED already moved the money earlier; completing it must not touch the wallet.
    expect(await expectConsistent(c.id)).toEqual(['50.00', '20.00']);
    const flipped = await db!.withdrawRequest.findUniqueOrThrow({
      where: { id: approved.id },
    });
    expect(flipped.status).toBe('COMPLETED');
    expect(
      await db!.withdrawRequest.count({
        where: { userId: { in: [a.id, b.id] }, status: 'PENDING' },
      }),
    ).toBe(0);
    // Resubmission is a no-op for the money.
    await controller().approveAllWithdrawals();
    expect(await expectConsistent(a.id)).toEqual(['40.00', '0.00']);
    expect(await expectConsistent(b.id)).toEqual(['0.00', '0.00']);
  },
);

run(
  'bulk approval racing itself debits each withdrawal exactly once',
  async () => {
    const user = await newUser();
    await fund(user.id, '100');
    await pendingWithdrawal(user.id, 30);
    await pendingWithdrawal(user.id, 20);
    await Promise.all([
      controller().approveAllWithdrawals(),
      controller().approveAllWithdrawals(),
    ]);
    expect(await expectConsistent(user.id)).toEqual(['50.00', '0.00']);
    expect(
      await db!.withdrawRequest.count({
        where: { userId: user.id, status: 'COMPLETED' },
      }),
    ).toBe(2);
  },
);

// --- Renovada recalculation tools --------------------------------------------------------------

const tx = (
  userId: string,
  amount: string,
  netAmount: string,
  description: string,
  createdAt = new Date(),
) =>
  db!.transaction.create({
    data: {
      userId,
      amount,
      netAmount,
      status: 'COMPLETED',
      description,
      createdAt,
    },
  });
const withdrawal = (
  userId: string,
  gross: string,
  status: 'COMPLETED' | 'APPROVED',
) =>
  db!.withdrawRequest.create({
    data: {
      userId,
      amount: gross,
      grossAmount: gross,
      fee: 0,
      pixKey: 'pix@local.test',
      status,
    },
  });

run(
  'recalcularBalanceMaquinetas sets net minus withdrawals as a log difference, repeatably',
  async () => {
    const { owner } = await newPlatform('RENOVADA');
    await fund(owner.id, '500', '15');
    await tx(owner.id, '100', '90', 'Maquineta A');
    await tx(owner.id, '50', '45', 'Maquineta B');
    await withdrawal(owner.id, '35', 'COMPLETED');
    const c = controller();
    const first = await c.recalcularBalanceMaquinetas();
    expect(first.details.balanceNovo).toBe('100.00');
    expect(await expectConsistent(owner.id)).toEqual(['100.00', '15.00']);
    await c.recalcularBalanceMaquinetas();
    expect(await expectConsistent(owner.id)).toEqual(['100.00', '15.00']);
    expect(
      await db!.balanceLog.count({
        where: { userId: owner.id, action: 'WALLET_RECALCULATE' },
      }),
    ).toBe(2);
  },
);

run(
  'recalcularBalanceMaquinetas floors the target at zero when withdrawals exceed receipts',
  async () => {
    const { owner } = await newPlatform('RENOVADA');
    await fund(owner.id, '40');
    await tx(owner.id, '10', '9', 'Maquineta');
    await withdrawal(owner.id, '50', 'APPROVED');
    await controller().recalcularBalanceMaquinetas();
    expect(await expectConsistent(owner.id)).toEqual(['0.00', '0.00']);
  },
);

run(
  'recalcularSaldoRenovadaPorData sets the period net and rejects bad input without writing',
  async () => {
    const { owner } = await newPlatform('RENOVADA');
    await fund(owner.id, '300');
    await tx(owner.id, '100', '91', 'Dízimo', new Date('2026-02-10T12:00:00Z'));
    await tx(
      owner.id,
      '40',
      '36',
      'Terminal: 1',
      new Date('2026-02-11T12:00:00Z'),
    );
    await tx(
      owner.id,
      '999',
      '900',
      'Dízimo antigo',
      new Date('2025-01-01T12:00:00Z'),
    );
    const c = controller();
    const bad = await c.recalcularSaldoRenovadaPorData('nope');
    expect(bad.success).toBe(false);
    expect(await expectConsistent(owner.id)).toEqual(['300.00', '0.00']);
    const ok = await c.recalcularSaldoRenovadaPorData('2026-01-01');
    expect(ok.detalhes.saldoNovo).toBe('127.00');
    expect(await expectConsistent(owner.id)).toEqual(['127.00', '0.00']);
    await c.recalcularSaldoRenovadaPorData('2026-01-01');
    expect(await expectConsistent(owner.id)).toEqual(['127.00', '0.00']);
  },
);

run(
  'renovadaRecalcular cleans non-keyword transactions and sets the gross balance',
  async () => {
    const { owner } = await newPlatform('RENOVADA');
    await fund(owner.id, '10');
    await tx(owner.id, '100', '91', 'Oferta culto');
    await tx(owner.id, '70', '60', 'Compra qualquer');
    await withdrawal(owner.id, '30', 'COMPLETED');
    const c = controller();
    const result = await c.renovadaRecalcular();
    expect(result.transacoesRemovidas).toBe(1);
    expect(await expectConsistent(owner.id)).toEqual(['70.00', '0.00']);
    await c.renovadaRecalcular();
    expect(await expectConsistent(owner.id)).toEqual(['70.00', '0.00']);
  },
);

run(
  'fixRenovadaWalletBalance logs the difference and stays consistent on repeat',
  async () => {
    const { owner } = await newPlatform('RENOVADA');
    await fund(owner.id, '999', '5');
    await tx(
      owner.id,
      '100',
      '91',
      'Dízimo',
      new Date('2026-04-01T12:00:00-03:00'),
    );
    await tx(
      owner.id,
      '40',
      '36',
      'Terminal: 9',
      new Date('2026-04-05T12:00:00-03:00'),
    );
    const c = controller();
    await c.fixRenovadaWalletBalance();
    const [balance, locked] = await expectConsistent(owner.id);
    expect(locked).toBe('5.00');
    expect(Number(balance)).toBeLessThan(999);
    await c.fixRenovadaWalletBalance();
    expect(await expectConsistent(owner.id)).toEqual([balance, '5.00']);
  },
);

// --- Bosque fix ---------------------------------------------------------------------------------

run(
  'fixBosqueWalletBalance sets period net minus withdrawals and survives a racing credit',
  async () => {
    const { owner } = await newPlatform('BOSQUE');
    await fund(owner.id, '700', '8');
    const inPeriod = new Date('2026-03-20T12:00:00-03:00');
    await tx(owner.id, '100', '90', 'Venda real', inPeriod);
    await tx(owner.id, '60', '50', 'Sincronização Bosque', inPeriod); // excluded
    await tx(
      owner.id,
      '500',
      '400',
      'Venda fora',
      new Date('2025-01-01T12:00:00Z'),
    ); // outside
    await db!.withdrawRequest.create({
      data: {
        userId: owner.id,
        amount: '25',
        grossAmount: '25',
        fee: 0,
        pixKey: 'pix@local.test',
        status: 'COMPLETED',
        createdAt: inPeriod,
      },
    });
    const c = controller();
    const result = await c.fixBosqueWalletBalance();
    expect(result.novoBalance).toBe(65);
    expect(await expectConsistent(owner.id)).toEqual(['65.00', '8.00']);
    await c.fixBosqueWalletBalance();
    expect(await expectConsistent(owner.id)).toEqual(['65.00', '8.00']);

    // A credit racing the fix: whichever commits first, wallet and ledger must still close.
    await Promise.all([
      c.fixBosqueWalletBalance(),
      db!.$transaction((t) =>
        applyWalletEntry(t, {
          userId: owner.id,
          action: 'DOM_WEBHOOK_COMPLETED',
          source: 'DOM_WEBHOOK',
          balanceDelta: 10,
        }),
      ),
    ]);
    const [after] = await expectConsistent(owner.id);
    expect(['65.00', '75.00']).toContain(after);
  },
);
