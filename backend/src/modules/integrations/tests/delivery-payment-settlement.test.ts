import { beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import {
  getModuleConfig,
  initializePlatformRegistryCache,
} from '../../module.registry';
import { deliveryAllocation } from '../delivery-payment-allocation';
import { LegacyPlatformPaymentCore } from '../../unified-platform/payments/legacy-platform-payment.core';
import { settleFinalNet } from '../../platform-core/link-settlement';

const key = 'sim-delivery_zero-grau';
const owner = { isActive: true, isPurged: false };
const platform = {
  id: 'platform',
  tag: 'ZERO-GRAU',
  name: 'Zero Grau',
  ownerUserId: 'owner',
  acquirer: 'DOM',
  feeMode: 'ADDITIVE_ONLY',
  isActive: true,
  owner,
};
const input = {
  price: 105.37,
  allocation: { merchantAmountCents: 10000, platformFeeCents: 537 },
  document: '52998224725',
  document_type: 'CPF',
  email: 'buyer@example.com',
  name: 'Maria Silva',
  holder_name: 'Maria Silva',
  token: 'test-token',
  bin: '424242',
  brand: 'visa',
  installments: 1,
};
const d = (n: number) => new Prisma.Decimal(n);

function fixture() {
  let row: any;
  const wallet = {
    id: 'wallet',
    balance: d(0),
    lockedBalance: d(0),
  };
  const logs: any[] = [];
  const merchant = {
    id: 'merchant',
    userId: 'seller',
    integrationKey: key,
    user: owner,
  };
  const p: any = {
    platform: { findUnique: async () => platform },
    platformIntegration: {
      findMany: async () => [{ url: key, platform }],
      findUnique: async () => ({ url: key }),
    },
    integrationMerchant: { findUnique: async () => merchant },
    financialPolicyRevision: {
      findMany: mock(async () => {
        throw new Error('Must not apply standard financial policy');
      }),
    },
    acquirerCatalogue: { findMany: async () => [{ code: 'DOM' }] },
    acquirerFeeSchedule: {
      findMany: async ({ where }: any) => [
        {
          acquirerCode: 'DOM',
          method: where.method,
          channel: where.channel,
          installments: where.installments,
          fixedCents: 50,
          ratePpm: 10_000,
          interestPpm: 0,
          base: 'BUYER_TOTAL',
          source: 'TEST',
          createdAt: new Date(0),
        },
      ],
    },
    transaction: {
      create: mock(async ({ data }: any) => {
        row = {
          id: 'sale',
          ...data,
          amount: d(data.amount),
          netAmount: d(data.netAmount),
          platformFee: d(data.platformFee),
        };
        return { ...row };
      }),
      findUnique: async () => ({ ...row }),
      update: async ({ data }: any) => {
        Object.assign(row, data);
        return { ...row };
      },
      updateMany: async ({ where, data }: any) => {
        if (where.status && row.status !== where.status) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    wallet: {
      upsert: async () => wallet,
      findUnique: async () => ({ ...wallet }),
      findUniqueOrThrow: async () => ({ ...wallet }),
    },
    balanceLog: {
      findFirst: async () =>
        logs.find((l) => l.action === 'LINK_SETTLEMENT_COMPLETED'),
      findMany: async ({ where }: any) =>
        logs.filter(
          (l) =>
            l.transactionId === where.transactionId &&
            where.action.in.includes(l.action),
        ),
      create: async ({ data }: any) => {
        logs.push(data);
        // Mirrors the database trigger: the wallet only moves through BalanceLog rows.
        wallet.balance = wallet.balance.plus(data.balanceDelta);
        wallet.lockedBalance = wallet.lockedBalance.plus(data.lockedDelta);
      },
    },
    transactionStatusHistory: { create: async () => ({}) },
    user: { findUnique: async () => null },
    affiliateCommission: { findUnique: async () => null },
  };
  const core = (allocation: any) =>
    new LegacyPlatformPaymentCore(
      p,
      {} as never,
      platform.tag,
      getModuleConfig(platform.tag)!,
      merchant.id,
      deliveryAllocation(key, allocation),
    );
  const service = {
    pix: async (body: any) =>
      core(body.allocation).createPaymentPix(merchant.userId, body),
    card: async (body: any) =>
      core(body.allocation).createPaymentCreditCard(merchant.userId, body),
  };
  return { p, service, row: () => ({ ...row }), wallet, logs };
}

describe('Delivery internal charge and wallet allocation', () => {
  beforeEach(async () => {
    await initializePlatformRegistryCache({
      platform: { findMany: async () => [platform] },
    } as never);
  });

  for (const method of ['pix', 'card'] as const)
    test(`${method}: stores allocation, charges exact total, credits and reverses only merchant share once`, async () => {
      const f = fixture();
      const transport = spyOn(
        LegacyPlatformPaymentCore.prototype as any,
        method === 'pix'
          ? 'createDomPagamentosPix'
          : 'createDomPagamentosCreditCard',
      ).mockResolvedValue({
        id: 'gateway',
        status: 'pending',
        pix_qrcode: 'qr',
        pix_content: 'copy',
      });
      try {
        await f.service[method](input);
        expect(transport.mock.calls[0][0]).toMatchObject({
          payment: { total: 105.37 },
        });
        expect(f.row()).toMatchObject({
          userId: 'seller',
          settlementBasis: 'FINAL_NET',
          // additive surcharge (5.37) + realized acquirer cost (0.50 + 1% of 105.37)
          totalFee: 6.92,
          acquirerFee: 1.55,
          financialSnapshot: {
            contract: 'SIM_DELIVERY_ALLOCATION_V1',
            totalAmountCents: 10537,
            merchantAmountCents: 10000,
            platformFeeCents: 537,
            acquirerCost: { acquirer: 'DOM', realizedCents: 155 },
          },
        });
        expect(f.row().netAmount.toNumber()).toBe(100);
        expect(f.row().platformFee.toNumber()).toBe(5.37);
        expect(f.p.financialPolicyRevision.findMany).not.toHaveBeenCalled();
        expect(f.wallet.balance.toNumber()).toBe(0);
        const pending = f.row();
        await settleFinalNet(f.p, pending, 'COMPLETED', 'WEBHOOK');
        await settleFinalNet(f.p, pending, 'COMPLETED', 'POLLING');
        expect(f.wallet.balance.toNumber()).toBe(100);
        expect(f.logs).toHaveLength(1);
        await settleFinalNet(f.p, f.row(), 'REFUNDED', 'REFUND');
        expect(f.wallet.balance.toNumber()).toBe(0);
        expect(f.logs).toHaveLength(2);
      } finally {
        transport.mockRestore();
      }
    });

  test('missing or inconsistent allocation cannot create a charge', async () => {
    const f = fixture();
    await expect(
      f.service.pix({ ...input, allocation: undefined }),
    ).rejects.toThrow('obrigatória');
    await expect(f.service.card({ ...input, price: 105 })).rejects.toThrow(
      'difere',
    );
    expect(f.p.transaction.create).not.toHaveBeenCalled();
  });
});
