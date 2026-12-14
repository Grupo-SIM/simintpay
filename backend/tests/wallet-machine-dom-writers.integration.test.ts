import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import { of } from 'rxjs';
import { installWalletConsistencyGuard } from './wallet-guard-fixture';
import { SyncMaquinetasUseCase } from '../src/application/use-cases/admin/sync-maquinetas.use-case';
import { ProcessDomWebhookUseCase } from '../src/application/use-cases/webhook/process-dom-webhook.use-case';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { initializePlatformMachineRegistry } from '../src/modules/platform-core/platform-machine-registry';
import { initializePlatformTaxasCache } from '../src/modules/platform-taxas/platform-taxas.store';

// Machine sync and DOM webhook writers (machine sale, ebook pending completion). Local disposable
// Postgres only (COPRODUCTION_TEST_DATABASE_URL, db push applied). Every scenario asserts
// Wallet == SUM(BalanceLog) after the writer, and that a repeated delivery does not credit twice.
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

const previousDomToken = process.env.DOM_TOKEN;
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
  process.env.DOM_TOKEN = 'local-fake-token';
});
afterAll(async () => {
  if (previousDomToken === undefined) delete process.env.DOM_TOKEN;
  else process.env.DOM_TOKEN = previousDomToken;
  await db?.$disconnect();
});
const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 60000);

const newUser = (extra: Record<string, unknown> = {}) =>
  db!.user.create({
    data: {
      email: `${crypto.randomUUID()}@local.test`,
      name: 'Writer',
      password: 'x',
      role: 'USER',
      ...extra,
    },
  });
const fund = (userId: string, balanceDelta: string) =>
  db!.balanceLog.create({
    data: {
      userId,
      action: 'SEED',
      source: 'TEST',
      balanceDelta,
      lockedDelta: '0',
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
    (sums._sum.balanceDelta ?? 0).toString() === '0'
      ? '0.00'
      : sums._sum.balanceDelta!.toFixed(2),
  );
  expect(w.lockedBalance.toFixed(2)).toBe(
    (sums._sum.lockedDelta ?? 0).toString() === '0'
      ? '0.00'
      : sums._sum.lockedDelta!.toFixed(2),
  );
  return [w.balance.toFixed(2), w.lockedBalance.toFixed(2)];
};

/** A platform with an owner wallet and one assigned terminal, visible to the registries. */
const machinePlatform = async () => {
  const owner = await newUser();
  await fund(owner.id, '1');
  const tag = `MACH${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const serial = `SER${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const platform = await db!.platform.create({
    data: { tag, name: tag, ownerUserId: owner.id },
  });
  await db!.platformMachine.create({
    data: {
      serial,
      platformId: platform.id,
      status: 'ASSIGNED',
      assignedAt: new Date(),
    },
  });
  await initializePlatformRegistryCache(db as never);
  await initializePlatformMachineRegistry(db as never);
  return { owner, tag, serial };
};

const syncWith = (items: unknown[]) =>
  new SyncMaquinetasUseCase(
    db as never,
    {
      get: () => of({ data: { transactions: items } }),
    } as never,
  );
const domSale = (serial: string, id: string, amountReais: number) => ({
  id,
  status: 'paid',
  amount: amountReais,
  payment_method: 'pix',
  installments: 1,
  type_operation: 'fisical',
  serial_number: serial,
  cod_external: `cod-${id}`,
  customer: { name: 'Cliente POS', document: '11111111111' },
});

run(
  'sync-maquinetas credits the net once and the wallet matches the log',
  async () => {
    const { owner, serial } = await machinePlatform();
    const id = `dom-${crypto.randomUUID()}`;
    const sync = syncWith([domSale(serial, id, 25)]);

    const first = await sync.execute(1);
    expect(first.synced).toBe(1);
    const tx = await db!.transaction.findUniqueOrThrow({
      where: { domPaymentId: id },
    });
    const [balance] = await expectConsistent(owner.id);
    expect(balance).toBe(tx.netAmount!.add(1).toFixed(2));

    // Same listing again: already synced, no second credit
    // (it may only backfill missing customer/card fields, which never touches the wallet).
    const again = await sync.execute(1);
    expect(again.errors).toBe(0);
    expect(await expectConsistent(owner.id)).toEqual([balance, '0.00']);
    const logs = await db!.balanceLog.findMany({
      where: { userId: owner.id, transactionId: tx.id },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('MAQUINETA_SYNC');
  },
);

run(
  'sync-maquinetas gross correction moves the wallet by the net difference only',
  async () => {
    const { owner, serial } = await machinePlatform();
    const id = `dom-${crypto.randomUUID()}`;
    await syncWith([domSale(serial, id, 0.25)]).execute(1);
    const before = await db!.transaction.findUniqueOrThrow({
      where: { domPaymentId: id },
    });
    await expectConsistent(owner.id);

    const fixed = await syncWith([domSale(serial, id, 25)]).execute(1);
    expect(fixed.synced).toBe(1);
    const after = await db!.transaction.findUniqueOrThrow({
      where: { domPaymentId: id },
    });
    expect(after.amount.toFixed(2)).toBe('25.00');
    const [balance] = await expectConsistent(owner.id);
    // Seed 1 + corrected net: the correction logged only the difference over the first credit.
    expect(balance).toBe(after.netAmount!.add(1).toFixed(2));
    const logs = await db!.balanceLog.findMany({
      where: { userId: owner.id, transactionId: before.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual([
      'MAQUINETA_SYNC',
      'MAQUINETA_CORRECTION',
    ]);

    // Replaying the corrected listing changes nothing.
    await syncWith([domSale(serial, id, 25)]).execute(1);
    expect(await expectConsistent(owner.id)).toEqual([balance, '0.00']);
  },
);

const webhookUseCase = () =>
  new ProcessDomWebhookUseCase(
    db as never,
    {} as never,
    {
      applyForTransaction: async () => undefined,
      reverseForTransaction: async () => undefined,
    } as never,
  );

run(
  'DOM machine webhook credits the net once, even redelivered or concurrent',
  async () => {
    const { owner, serial } = await machinePlatform();
    const id = `dom-${crypto.randomUUID()}`;
    const uc = webhookUseCase();
    const send = (signature: string) =>
      uc.execute({
        event: 'charge',
        signature: `${id}-${signature}`,
        data: {
          id,
          amount: 2500,
          status: 'paid',
          payment_method: 'pix',
          installments: 1,
          serial_number: serial,
          customer: { name: 'Cliente POS' },
        },
      });

    await Promise.allSettled([send('a'), send('b')]);
    await send('c');
    const txs = await db!.transaction.findMany({
      where: { domPaymentId: id },
    });
    expect(txs).toHaveLength(1);
    const [balance] = await expectConsistent(owner.id);
    expect(balance).toBe(txs[0].netAmount!.add(1).toFixed(2));
    const logs = await db!.balanceLog.findMany({
      where: { userId: owner.id, transactionId: txs[0].id },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('MACHINE_SYNC');
  },
);

run(
  'DOM ebook webhook completes the pending entry and credits the seller once',
  async () => {
    const seller = await newUser();
    await fund(seller.id, '3');
    const orderNumber = `ORD-2026-${Math.floor(100000 + Math.random() * 899999)}`;
    const entry = await db!.transaction.create({
      data: {
        userId: seller.id,
        domPaymentId: `EBOOK_PENDING_${orderNumber}`,
        amount: 100,
        netAmount: 85,
        totalFee: 15,
        status: 'PENDING',
        paymentMethod: 'PIX',
        platformTag: 'EBOOK',
        description: `${orderNumber} [TENANT:EBOOK]`,
      },
    });
    const paymentId = `pay-${crypto.randomUUID()}`;
    const uc = webhookUseCase();
    const send = (signature: string) =>
      uc.execute({
        event: 'charge',
        signature: `${paymentId}-${signature}`,
        data: {
          id: paymentId,
          amount: 10000,
          status: 'paid',
          payment_method: 'pix',
          installments: 1,
          cod_external: entry.id,
          customer: { name: 'Buyer', email: 'b@local.test' },
        },
      });

    await Promise.allSettled([send('a'), send('b')]);
    await send('c');
    const done = await db!.transaction.findUniqueOrThrow({
      where: { id: entry.id },
    });
    expect(done.status).toBe('COMPLETED');
    const [balance] = await expectConsistent(seller.id);
    expect(balance).toBe(done.netAmount!.add(3).toFixed(2));
    const logs = await db!.balanceLog.findMany({
      where: { userId: seller.id, transactionId: entry.id },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('EBOOK_PENDING_COMPLETED');
  },
);
