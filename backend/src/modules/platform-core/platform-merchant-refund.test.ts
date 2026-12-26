import { describe, expect, mock, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { encryptPlatformSecret } from '../platform-integrations/platform-secrets';
import { PlatformMerchantsService } from './platform-merchants.service';

process.env.PLATFORM_CONFIG_ENCRYPTION_KEY ??= 'a'.repeat(64);

const context = {
  id: 'platform',
  tag: 'SHOP',
  ownerUserId: 'owner',
  acquirer: 'DOM' as const,
  delivery: {
    credentialId: 'credential',
    merchantId: 'merchant',
    externalCompanyId: 'company',
  },
};

function fixture(status = 'COMPLETED', remoteStatus = 'paid') {
  const prisma = {
    platformApiCredential: {
      findUnique: async () => ({
        isActive: true,
        source: 'delivery',
        platformId: 'platform',
        merchantId: 'merchant',
        externalCompanyId: 'company',
        profile: {
          isActive: true,
          acquirer: 'DOM',
          code: 'DELIVERY',
          encryptedCredential: encryptPlatformSecret('token'),
        },
      }),
    },
    integrationMerchant: {
      findUnique: async () => ({
        id: 'merchant',
        userId: 'merchant-user',
        user: { isActive: true, isPurged: false },
      }),
    },
    platform: {
      findUnique: async () => ({
        id: 'platform',
        tag: 'SHOP',
        ownerUserId: 'owner',
        isActive: true,
        owner: { isActive: true, isPurged: false },
      }),
    },
    transaction: {
      findFirst: async () => ({
        id: 'tx',
        status,
        domPaymentId: 'dom',
        amount: new Prisma.Decimal(30),
        refundedAmount: new Prisma.Decimal(10),
      }),
    },
  };
  const dom = {
    getDomTransactionDetail: mock(async () => ({
      order: { type: remoteStatus },
    })),
    refundTransaction: mock(async () => ({ accepted: true })),
  };
  const finance = {
    cents: (value: Prisma.Decimal) => value.mul(100).toNumber(),
  };
  const service = new PlatformMerchantsService(
    prisma as never,
    {} as never,
    finance as never,
    undefined,
    dom as never,
  );
  return {
    dom,
    refund: (amountCents?: number) =>
      service.refundPayment(context as never, 'company', 'dom', {
        amountCents,
      }),
  };
}

describe('Merchant refund', () => {
  test('omits the amount when refunding everything left', async () => {
    const { dom, refund } = fixture();
    await refund();
    await refund(2000);
    for (const call of dom.refundTransaction.mock.calls as unknown[][])
      expect(call[2]).toMatchObject({ amountCents: undefined });
    expect(dom.refundTransaction).toHaveBeenCalledTimes(2);
  });
  test('sends a partial amount and refuses one above the balance', async () => {
    const { dom, refund } = fixture();
    await refund(500);
    expect(
      (dom.refundTransaction.mock.calls as unknown[][])[0][2],
    ).toMatchObject({ amountCents: 500 });
    await expect(refund(2001)).rejects.toMatchObject({ status: 409 });
    await expect(refund(0)).rejects.toMatchObject({ status: 400 });
  });
  test('answers success without refunding again', async () => {
    for (const { dom, refund } of [
      fixture('REFUNDED'),
      fixture('COMPLETED', 'refunded'),
    ]) {
      expect(await refund()).toMatchObject({ transactionId: 'tx' });
      expect(dom.refundTransaction).not.toHaveBeenCalled();
    }
  });
  test('refuses unpaid payments and simultaneous requests', async () => {
    await expect(fixture('PENDING').refund()).rejects.toMatchObject({
      status: 409,
    });
    const { dom, refund } = fixture();
    const results = await Promise.allSettled([refund(), refund()]);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(dom.refundTransaction).toHaveBeenCalledTimes(1);
  });
});
