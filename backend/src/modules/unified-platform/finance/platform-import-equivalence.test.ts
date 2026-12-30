import { Prisma } from '@prisma/client';
import { initializePlatformRegistryCache } from '../../module.registry';
import { calculateSellerNetValue } from '../../../application/helpers/transaction-fee.helper';
import { beforeAll, afterEach, expect, mock, test } from 'bun:test';
import { PlatformSubscriptionCapabilitiesService } from '../../platform-core/platform-subscription-capabilities.service';
import { PlatformFinanceService } from './platform-finance.service';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';
beforeAll(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as any),
);
function fixture() {
  const prisma: any = {
    platform: {
      findUnique: async () => ({
        isActive: true,
        ownerUserId: 'owner',
        acquirer: 'DOM',
        owner: { isActive: true },
      }),
    },
    user: {
      findUnique: async () => ({ isActive: true }),
      findMany: async () => [{ id: 'owner' }],
    },
    transaction: {
      findUnique: async () => null,
      create: mock(async ({ data }: any) => ({ id: 'entry', ...data })),
    },
    wallet: {
      upsert: mock(async () => ({})),
      update: mock(async () => ({})),
      // The BalanceLog trigger moves the wallet; the ledger only reads it back.
      findUniqueOrThrow: mock(async () => ({
        balance: new Prisma.Decimal(0),
        lockedBalance: new Prisma.Decimal(0),
      })),
    },
    balanceLog: { create: mock(async () => ({})) },
    $transaction: async (f: any) => f(prisma),
  };
  const finance = new PlatformFinanceService(prisma);
  return { prisma, finance };
}
test('PAGATG payment import writes the ledger entry and credits the net amount', async () => {
  const { finance, prisma } = fixture();
  const result = await finance.importEntry(
    { id: 'platform', tag: 'PAGATG', ownerUserId: 'owner', acquirer: 'DOM' },
    {
      referenceId: 'invoice',
      amountCents: 1234,
      netAmountCents: 1200,
      kind: 'payment',
      paymentMethod: 'PIX',
      description: 'Plano',
    },
  );
  expect(result).toMatchObject({ success: true, created: true });
  const row = prisma.transaction.create.mock.calls[0][0].data;
  expect(row).toMatchObject({
    userId: 'owner',
    status: 'COMPLETED',
    paymentMethod: 'PIX',
    acquirer: 'DOM',
  });
  expect(Number(row.amount)).toBe(12.34);
  expect(Number(row.netAmount)).toBe(12);
  expect(
    Number(prisma.balanceLog.create.mock.calls[0][0].data.balanceDelta),
  ).toBe(12);
});
test('plan mirror rejects global code owned by another product', async () => {
  const { prisma, finance } = fixture();
  prisma.offer = {
    findUnique: async () => ({ ownerUserId: 'owner', platformTag: 'OTHER' }),
    update: mock(async () => ({})),
    create: mock(async () => ({})),
  };
  await expect(
    finance.mirrorPlan('PAGATG', 'owner', 'plan', {
      name: 'Plano',
      price: 10,
      type: 'MONTHLY',
    }),
  ).rejects.toThrow('Plano sem vínculo');
  expect(prisma.offer.update).not.toHaveBeenCalled();
});

test('existing Pagatg plan import creates the offer without creating provider subscriptions', async () => {
  const current = fixture();
  const context = {
    id: 'platform',
    tag: 'PAGATG',
    ownerUserId: 'owner',
    acquirer: 'DOM' as const,
  };
  for (const f of [current]) {
    f.prisma.platform.findUnique = async () => ({
      ...context,
      isActive: true,
      owner: { isActive: true },
    });
    f.prisma.offer = {
      findUnique: async () => null,
      create: mock(async ({ data }: any) => ({ id: 'plan', ...data })),
    };
  }
  const canonical = new PlatformSubscriptionCapabilitiesService(
    current.prisma,
    { resolve: async () => context } as any,
    { get: () => current.finance } as any,
  );
  const after = await canonical.importPlan(context, {
    code: 'existing',
    name: 'Plano',
    amountCents: 1234,
    type: 'MONTHLY',
    externalPlanId: 'provider',
  });
  expect(after).toBeDefined();
  const b = current.prisma.offer.create.mock.calls[0][0].data;
  expect(b.code).toBe('existing');
  expect(b.platformTag).toBe('PAGATG');
  expect(b.ownerUserId).toBe('owner');
  await expect(
    canonical.importPlan(
      { ...context, tag: 'OTHER' },
      { code: 'existing', name: 'Plano', amountCents: 1234, type: 'MONTHLY' },
    ),
  ).rejects.toThrow();
  current.prisma.platform.findUnique = async () => ({
    ...context,
    ownerUserId: 'transferred',
    isActive: true,
    owner: { isActive: true },
  });
  await expect(
    canonical.importPlan(context, {
      code: 'existing',
      name: 'Plano',
      amountCents: 1234,
      type: 'MONTHLY',
    }),
  ).rejects.toThrow('Contexto');
  expect(current.prisma.offer.create).toHaveBeenCalledTimes(1);
});

afterEach(async () =>
  initializePlatformRegistryCache({
    platform: { findMany: async () => [] },
  } as any),
);
for (const kind of ['pending', 'commission'] as const)
  test(`Ebook ${kind} import preserves ledger without crediting owner wallet`, async () => {
    await initializePlatformRegistryCache({
      platform: {
        findMany: async () => [{ tag: 'EBOOK', ownerUserId: 'owner' }],
      },
    } as any);
    const current = fixture();
    const amount = 12.34;
    const net =
      kind === 'pending'
        ? calculateSellerNetValue(amount, 1, 'EBOOK', 'pix')
        : amount;
    const after = await current.finance.importEntry(
      { id: 'platform', tag: 'EBOOK', ownerUserId: 'owner', acquirer: 'DOM' },
      {
        referenceId: 'order',
        amountCents: 1234,
        netAmountCents: Math.round(net * 100),
        kind,
        paymentMethod: 'PIX',
        description: kind === 'pending' ? 'order' : 'Comissão de afiliado',
        ...(kind === 'pending'
          ? {
              customerName: 'Buyer',
              customerEmail: 'buyer@example.com',
              customerDocument: '123.456.789-01',
            }
          : {}),
      },
    );
    expect(after).toMatchObject({ success: true, created: true });
    const b = current.prisma.transaction.create.mock.calls[0][0].data;
    expect(new Prisma.Decimal(b.amount).toFixed(2)).toEqual('12.34');
    expect(new Prisma.Decimal(b.netAmount).toFixed(2)).toEqual(
      new Prisma.Decimal(Math.round(net * 100) / 100).toFixed(2),
    );
    expect(b.userId).toEqual('owner');
    expect(b.status).toEqual(kind === 'pending' ? 'PENDING' : 'COMPLETED');
    expect(b.domPaymentId).toEqual(
      kind === 'pending' ? 'EBOOK_PENDING_order' : 'EBOOK_AFFCOMM_order',
    );
    if (kind === 'pending') {
      expect(b.customerName).toEqual('Buyer');
      expect(b.customerEmail).toEqual('buyer@example.com');
      expect(b.customerDocument).toEqual('12345678901');
    }
    expect(current.prisma.balanceLog.create).not.toHaveBeenCalled();
  });
