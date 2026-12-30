import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { PlatformFinanceService } from '../../unified-platform/finance/platform-finance.service';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';
import { platformWithdrawalQuote } from '../platform-withdrawal.adapter';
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
          { tag, key: 'TAXA_SAQUE_EXTRA', value: 3.5 },
          { tag, key: 'SAQUE_MIN', value: 100 },
        ]),
    },
  } as any),
);
afterEach(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as any),
);
function fixture(tag: string, Service?: any, Controller?: any) {
  const context = {
    id: 'product',
    tag,
    ownerUserId: 'owner',
    acquirer: 'DOM' as const,
  };
  const platform = {
    ...context,
    isActive: true,
    owner: { isActive: true, isPurged: false },
  };
  const walletRow = {
    id: 'wallet',
    balance: new Prisma.Decimal(1000),
    lockedBalance: new Prisma.Decimal(10),
    version: 2,
  };
  const p: any = {
    platform: { findUnique: mock(async () => platform) },
    user: {
      findUnique: async () => ({ id: 'owner', isActive: true }),
      findMany: async () => [{ id: 'owner' }],
    },
    wallet: {
      findUnique: async () => walletRow,
      findUniqueOrThrow: async () => walletRow,
      updateMany: mock(async () => ({ count: 1 })),
    },
    withdrawRequest: {
      findUnique: async () => null,
      findFirst: async () => null,
      findMany: async () => [],
      create: mock(async ({ data }: any) => ({ id: 'withdrawal', ...data })),
    },
    transaction: {
      aggregate: async () => ({ _sum: { netAmount: 1000 } }),
      count: async () => 0,
    },
    balanceLog: { create: mock(async () => ({})) },
    $executeRaw: mock(async () => 1),
    $transaction: async (fn: any) => fn(p),
  };
  const finance = new PlatformFinanceService(p);
  const controller = Service && new Controller(new Service(p, finance));
  return { p, platform, finance, controller, context };
}
for (const tag of products)
  test(`${tag} canonical withdrawal records gross, fee and net and reserves once`, async () => {
    const f = fixture(tag);
    // The PAGATG minimum applies to the net amount, so the fee goes on top.
    const gross = tag === 'PAGATG' ? 10350 : 10000;
    const result = await f.finance.requestWithdrawal(f.context, {
      amountCents: gross,
      pixKey: ' key ',
      idempotencyKey: 'request',
    });
    expect(result).toMatchObject({
      grossAmountCents: gross,
      amountCents: gross - 350,
      feeCents: 350,
    });
    const row = f.p.withdrawRequest.create.mock.calls[0][0].data;
    expect(row).toMatchObject({ userId: 'owner', acquirer: 'DOM' });
    expect(row.platform).toBe(tag);
    expect(f.p.balanceLog.create).toHaveBeenCalledTimes(1);
    expect(f.p.wallet.updateMany).not.toHaveBeenCalled();
  });
for (const [tag, Service, Controller] of definitions) {
  test(`${tag} withdrawal alias and canonical persist same amounts, fees and registered acquirer`, async () => {
    const a = fixture(tag, Service, Controller),
      b = fixture(tag, Service, Controller);
    const legacyAmount = 100;
    const grossCents = 10000;
    const alias = await a.controller.requestWithdraw({
      cpf: '12345678901',
      userId: 'owner',
      amount: legacyAmount,
      pixKey: ' key ',
    });
    const canonical = await b.finance.requestWithdrawal(b.context, {
      amountCents: grossCents,
      pixKey: ' key ',
      idempotencyKey: 'request',
    });
    expect(alias).toMatchObject({ success: true, id: canonical.id });
    const old = a.p.withdrawRequest.create.mock.calls[0][0].data;
    const current = b.p.withdrawRequest.create.mock.calls[0][0].data;
    for (const key of ['userId', 'pixKey', 'status', 'acquirer'])
      expect(old[key]).toEqual(current[key]);
    // Legacy aliases historically stored the tag in lower case.
    expect(old.platform.toUpperCase()).toBe(current.platform);
    for (const key of ['amount', 'grossAmount', 'fee'])
      expect(new Prisma.Decimal(old[key]).equals(current[key])).toBe(true);
    expect(current.acquirer).toBe('DOM');
    expect(canonical.grossAmountCents).toBe(grossCents);
    expect(canonical.amountCents + canonical.feeCents).toBe(grossCents);
    // The wallet is moved by the BalanceLog trigger: a reservation is one WITHDRAW_REQUESTED row.
    expect(a.p.balanceLog.create).toHaveBeenCalledTimes(1);
    expect(b.p.balanceLog.create).toHaveBeenCalledTimes(1);
    expect(b.p.wallet.updateMany).not.toHaveBeenCalled();
  });
  test(`${tag} alias blocks missing/inactive registered platform before financial writes`, async () => {
    const f = fixture(tag, Service, Controller);
    f.platform.isActive = false;
    await expect(
      f.controller.requestWithdraw({
        cpf: '12345678901',
        userId: 'owner',
        amount: 100,
        pixKey: 'key',
      }),
    ).rejects.toThrow('alterado/inativo');
    expect(f.p.withdrawRequest.create).not.toHaveBeenCalled();
    expect(f.p.wallet.updateMany).not.toHaveBeenCalled();
    f.p.platform.findUnique.mockResolvedValue(null);
    await expect(
      f.controller.requestWithdraw({
        cpf: '12345678901',
        userId: 'owner',
        amount: 100,
        pixKey: 'key',
      }),
    ).rejects.toThrow('Plataforma não cadastrada');
    expect(f.p.withdrawRequest.create).not.toHaveBeenCalled();
  });
}
test('merchant quote keeps gross basis even for products with net-priced owner withdrawals', () => {
  const quote = platformWithdrawalQuote(
    'PAGATG',
    new Prisma.Decimal(100),
    true,
  );
  expect(quote.amount.toString()).toBe('96.5');
  expect(quote.fee.toString()).toBe('3.5');
});
