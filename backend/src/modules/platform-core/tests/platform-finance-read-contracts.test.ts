import { matches } from './platform-query-fixture';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { PlatformFinanceService } from '../../unified-platform/finance/platform-finance.service';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';
import { InternalAtlasFinanceService } from '../../unified-platform/finance/legacy-atlas-finance.service';
import { InternalAtlasFinanceController } from '../../../presentation/controllers/internal-atlas-finance.controller';
import { InternalAreaflixFinanceService } from '../../unified-platform/finance/legacy-areaflix-finance.service';
import { InternalAreaflixFinanceController } from '../../../presentation/controllers/internal-areaflix-finance.controller';
const definitions = [
  ['ATLAS', InternalAtlasFinanceService, InternalAtlasFinanceController],
  [
    'AREAFLIX',
    InternalAreaflixFinanceService,
    InternalAreaflixFinanceController,
  ],
] as const;
const products = ['ATLAS', 'AREAFLIX', 'BOSQUE', 'RENOVADA', 'PAGATG'];
beforeEach(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: {
      findMany: async () =>
        products.flatMap((tag) => [
          { tag, key: 'TAXA_SERVICO', value: 4 },
          { tag, key: 'TAXA_FIXA_TRANSACAO', value: 1 },
          { tag, key: 'SAQUE_MIN', value: 100 },
          { tag, key: 'TAXA_SAQUE_EXTRA', value: 3 },
        ]),
    },
  } as any),
);
afterEach(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as any),
);
// Evaluate the Prisma predicates instead of returning the same rows for every tenant.

function fixture(tag: string, Service?: any, Controller?: any) {
  const state = { userExists: true };
  const date = new Date('2026-10-15T12:00:00Z');
  const tx = {
    id: 'tx',
    userId: 'owner',
    amount: new Prisma.Decimal(120),
    netAmount: new Prisma.Decimal(110),
    platformFee: new Prisma.Decimal(7),
    acquirerFee: new Prisma.Decimal(3),
    status: 'COMPLETED',
    description: `[TENANT:${tag}] Buyer`,
    platformTag: tag,
    paymentMethod: 'PIX',
    createdAt: date,
    updatedAt: date,
    domPaymentId: 'provider',
  };
  const txs = [
    tx,
    {
      ...tx,
      id: 'foreign',
      userId: 'owner',
      description: '[TENANT:OTHER] Buyer',
      platformTag: 'OTHER',
    },
  ];
  const withdrawals = ['PENDING', 'COMPLETED'].map((status, i) => ({
    id: `w${i}`,
    userId: 'owner',
    platform: tag,
    status,
    amount: new Prisma.Decimal(17),
    grossAmount: new Prisma.Decimal(20),
    fee: new Prisma.Decimal(3),
    pixKey: 'key',
    createdAt: date,
    updatedAt: date,
  }));
  const queries: any[] = [];
  const model = (rows: any[]) => ({
    findMany: async (q: any) => {
      queries.push(q);
      const selected = rows.filter((row) => matches(row, q.where));
      return selected.slice(
        q.skip ?? 0,
        q.take === undefined ? undefined : (q.skip ?? 0) + q.take,
      );
    },
    count: async (q: any) => rows.filter((row) => matches(row, q.where)).length,
    findFirst: async ({ where }: any) =>
      rows.find((row) => matches(row, where)) ?? null,
    findUnique: async ({ where }: any) =>
      rows.find((row) => matches(row, where)) ?? null,
    aggregate: async (q: any) => {
      const selected = rows.filter((row) => matches(row, q.where));
      return {
        _sum: Object.fromEntries(
          Object.keys(q._sum ?? {}).map((key) => [
            key,
            selected.reduce(
              (sum, row) => sum.plus(row[key] ?? 0),
              new Prisma.Decimal(0),
            ),
          ]),
        ),
        _count: selected.length,
      };
    },
  });
  const wallet = {
    balance: new Prisma.Decimal(100),
    lockedBalance: new Prisma.Decimal(10),
  };
  const p: any = {
    user: {
      findMany: async () => (state.userExists ? [{ id: 'owner' }] : []),
      findUnique: async () => (state.userExists ? { id: 'owner' } : null),
    },
    wallet: { findFirst: async () => wallet, findUnique: async () => wallet },
    offerAccess: { findMany: async () => [] },
    transaction: model(txs),
    withdrawRequest: model(withdrawals),
    platform: { count: async () => 2 },
    // Wallet share of the platform, read with raw SQL by the Atlas summary only.
    $queryRaw: async () => [
      {
        uid: 'owner',
        allWd: new Prisma.Decimal(20),
        pendingWd: new Prisma.Decimal(20),
        periodWd: new Prisma.Decimal(20),
        key: tag,
        balance: new Prisma.Decimal(60),
        locked: new Prisma.Decimal(10),
        received: new Prisma.Decimal(80),
        withdrawn: new Prisma.Decimal(20),
        pendingAll: new Prisma.Decimal(20),
        platformName: tag,
        isActive: true,
      },
    ],
  };
  const finance = new PlatformFinanceService(p);
  const service = Service && new Service(p, finance);
  return {
    state,
    p,
    queries,
    txs,
    tx,
    service,
    controller: Service && new Controller(service),
    finance,
    withdrawals,
  };
}
const contextOf = (tag: string) => ({
  id: 'p',
  tag,
  ownerUserId: 'owner',
  acquirer: 'DOM' as const,
});
for (const tag of products)
  test(`${tag} canonical reads keep cents, fees and exclude other products`, async () => {
    const { finance } = fixture(tag);
    const summary = await finance.summary(contextOf(tag));
    expect(summary.availableBalanceCents).toBe(9000);
    expect(summary.walletScope).toBe('shared-owner');
    const withdrawals = await finance.withdrawals(contextOf(tag));
    expect(withdrawals.meta.total).toBe(2);
    expect(withdrawals.data[0].amountCents).toBe(1700);
    const transactions = await finance.transactions(contextOf(tag));
    expect(transactions.data).toHaveLength(1);
    expect(transactions.data[0]).toMatchObject({
      id: 'tx',
      amountCents: 12000,
      netAmountCents: 11000,
      platformFeeCents: 700,
      acquirerFeeCents: 300,
    });
  });
test('Atlas summary alias keeps the wallet and the product share in reais', async () => {
  const f = fixture(
    'ATLAS',
    InternalAtlasFinanceService,
    InternalAtlasFinanceController,
  );
  const summary = await f.controller.summary('12345678901');
  expect(summary.availableBalance).toBe(90);
  expect(summary.atlas).toEqual({
    balance: 60,
    available: 50,
    pendingWithdraws: 20,
  });
});
test('AreaFlix wallet and withdrawal aliases keep reais, rows and pagination', async () => {
  const f = fixture(
    'AREAFLIX',
    InternalAreaflixFinanceService,
    InternalAreaflixFinanceController,
  );
  expect((await f.controller.wallet('12345678901')).availableBalance).toBe(90);
  const result = await f.controller.withdrawals('12345678901', '1', '10');
  expect(result.meta.totalItems).toBe(2);
  expect(result.withdrawals[0]).toMatchObject({
    id: 'w0',
    amount: 17,
    status: 'PENDING',
    pixKey: 'key',
  });
});
test('AreaFlix withdrawal totals preserve pending/completed units', async () => {
  const f = fixture(
    'AREAFLIX',
    InternalAreaflixFinanceService,
    InternalAreaflixFinanceController,
  );
  expect(await f.controller.withdrawalTotals('12345678901')).toEqual({
    pendingGross: 20,
    completedGross: 20,
  });
});
test('Atlas withdrawal status preserves its contract and not-found error', async () => {
  const f = fixture(
    'ATLAS',
    InternalAtlasFinanceService,
    InternalAtlasFinanceController,
  );
  expect(await f.controller.getWithdrawStatus('w0')).toMatchObject({
    id: 'w0',
    status: 'PENDING',
  });
  const canonical = await f.finance.withdrawal(
    { id: 'p', tag: 'ATLAS', ownerUserId: 'owner', acquirer: 'DOM' },
    'w0',
  );
  expect(canonical).toMatchObject({
    id: 'w0',
    amountCents: 1700,
    grossAmountCents: 2000,
    feeCents: 300,
    status: 'PENDING',
  });
  await expect(
    f.finance.withdrawal(
      { id: 'p', tag: 'OTHER', ownerUserId: 'owner', acquirer: 'DOM' },
      'w0',
    ),
  ).rejects.toThrow('Saque não encontrado');
  await expect(f.controller.getWithdrawStatus('missing')).rejects.toThrow(
    'Saque não encontrado',
  );
});
test('Ebook configuration exposes active target fee and decimal liquidity in cents', async () => {
  await initializePlatformTaxasCache({
    platformTaxaOverride: {
      findMany: async () => [
        { tag: 'EBOOK', key: 'TAXA_FIXA_TRANSACAO', value: 1 },
        { tag: 'EBOOK', key: 'SAQUE_MIN', value: 100 },
        { tag: 'EBOOK', key: 'TAXA_SAQUE_EXTRA', value: 3 },
      ],
    },
  } as any);
  const prisma = {
    financialPolicyRevision: {
      findMany: async () => [
        {
          tag: 'GLOBAL',
          id: 'rev',
          version: 1,
          schemaVersion: 1,
          document: {
            schemaVersion: 1,
            targetFeePpm: 149900,
            lanes: {},
          },
        },
      ],
    },
    platform: {
      findUnique: async () => ({
        targetFeePpm: null,
        absorbCustomerInterest: false,
        customerInterestRates: null,
      }),
    },
    acquirerCatalogue: {
      findMany: async () => [{ code: 'DOM', name: 'DOM', active: true }],
    },
    acquirerFeeSchedule: {
      findMany: async () => [
        {
          acquirer: 'DOM',
          method: 'PIX',
          channel: 'ONLINE',
          installments: 1,
          fixedCents: 100,
          ratePpm: 9800,
          interestPpm: 0,
          base: 'BUYER_TOTAL',
          createdAt: new Date(),
        },
      ],
    },
  } as any;
  const finance = new PlatformFinanceService(prisma);
  const cfg = await finance.config({
    id: 'p',
    tag: 'EBOOK',
    ownerUserId: 'owner',
    acquirer: 'DOM',
  });
  expect(cfg).toMatchObject({
    unit: 'cents',
    effectiveTargetFeePpm: 149900,
    pixProcessingRatePpm: 149900,
    liquidityRate: 0.8501,
    transactionFeeCents: 0,
    fixedTransactionFeeCents: 100,
    cashbackAmountCents: 0,
    withdrawal: expect.objectContaining({
      minimumCents: 10000,
      fixedFeeCents: 300,
      percentFee: 0,
    }),
  });
});
