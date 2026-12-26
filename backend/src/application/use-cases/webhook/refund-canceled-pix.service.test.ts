import { describe, expect, mock, test } from 'bun:test';
import { RefundCanceledPixService } from './refund-canceled-pix.service';

mock.module('../../../modules/platform-integrations/platform-secrets', () => ({
  decryptPlatformSecret: () => 'token',
}));

function fixture(status: string) {
  let refundAt: Date | null = null;
  const prisma = {
    paymentIntegrationProfile: {
      findUnique: mock(async () => ({ encryptedCredential: 'encrypted' })),
    },
    transaction: {
      findMany: mock(async () =>
        refundAt ? [] : [{ id: 'tx', domPaymentId: 'dom' }],
      ),
      update: mock(async ({ data }: any) => {
        if ('cancelRefundAt' in data) refundAt = data.cancelRefundAt;
      }),
      updateMany: mock(async ({ data }: any) => {
        if (refundAt) return { count: 0 };
        refundAt = data.cancelRefundAt;
        return { count: 1 };
      }),
    },
  };
  const gateway = {
    getDomTransactionDetail: mock(async () => ({ order: { type: status } })),
    refundTransaction: mock(async () => ({ accepted: true })),
  };
  return {
    gateway,
    service: new RefundCanceledPixService(prisma as never, gateway as never),
  };
}

describe('Cancelled PIX', () => {
  test('is left alone while unpaid', async () => {
    const { service, gateway } = fixture('pending');
    await service.sweep();
    expect(gateway.refundTransaction).not.toHaveBeenCalled();
  });
  test('is refunded once when paid', async () => {
    const { service, gateway } = fixture('paid');
    await service.sweep();
    await service.sweep();
    expect(gateway.refundTransaction).toHaveBeenCalledTimes(1);
  });
  test('retries a refused refund', async () => {
    const { service, gateway } = fixture('paid');
    gateway.refundTransaction.mockRejectedValueOnce(new Error('DOM down'));
    await service.sweep();
    await service.sweep();
    expect(gateway.refundTransaction).toHaveBeenCalledTimes(2);
  });
});
