import { CART_RECOVERY_DEFAULTS } from './cart-recovery.settings';
import { CheckoutCartService } from './checkout-cart.service';

const contact = (over: Record<string, unknown> = {}) => ({
  customerName: 'Maria',
  customerEmail: 'maria@test.dev',
  customerPhone: '11999999999',
  ...over,
});

function setup() {
  const offer = {
    id: 'offer',
    code: 'OFFER1',
    name: 'Curso',
    amountCents: 10000,
    ownerUserId: 'seller',
    platformTag: null,
    isActive: true,
    expiresAt: null,
    renewalMode: 'NONE',
    products: [],
    funnelItems: [],
  };
  const carts: Record<string, any>[] = [];
  const sequenceUpdates: any[] = [];
  const matches = (row: Record<string, any>, where: Record<string, any>) =>
    Object.entries(where).every(([key, value]) => (row[key] ?? null) === value);
  const checkoutCart = {
    findFirst: async ({ where }: any) =>
      carts.find((c) => matches(c, where)) ?? null,
    findUnique: async ({ where }: any) =>
      carts.find((c) => matches(c, where)) ?? null,
    create: async ({ data }: any) => {
      const row = { id: `cart-${carts.length + 1}`, step: 'FORM', ...data };
      carts.push(row);
      return row;
    },
    update: async ({ where, data }: any) =>
      Object.assign(
        carts.find((c) => c.id === where.id)!,
        data,
      ),
    updateMany: async ({ where, data }: any) => {
      const rows = carts.filter((c) => matches(c, where));
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    },
  };
  const prisma = {
    checkoutCart,
    offer: { findUnique: async () => offer },
    recoverySequence: {
      updateMany: async (args: any) => {
        sequenceUpdates.push(args);
        return { count: 1 };
      },
    },
  };
  const service = new CheckoutCartService(
    prisma as never,
    {
      resolveFor: async () => ({ effective: CART_RECOVERY_DEFAULTS }),
    } as never,
  );
  return { service, carts, prisma, sequenceUpdates };
}

describe('CheckoutCartService', () => {
  it('keeps the same link when the buyer reopens it and the form is saved again', async () => {
    const { service, carts } = setup();
    const { token } = await service.capture('OFFER1', contact(), {});
    const again = await service.capture(
      'OFFER1',
      contact({ customerName: 'Maria Silva', recoveryToken: token }),
      {},
    );
    expect(again.token).toBe(token);
    expect(carts).toHaveLength(1);
    expect((await service.resolveToken(token))?.customer.name).toBe(
      'Maria Silva',
    );
  });

  it('never gives the link of a known phone to someone without its token', async () => {
    const { service, carts } = setup();
    const { token } = await service.capture('OFFER1', contact(), {});
    const stranger = await service.capture(
      'OFFER1',
      contact({ customerName: 'Outra pessoa' }),
      {},
    );
    expect(stranger.token).not.toBe(token);
    expect(carts[0].customerName).toBe('Maria');
  });

  it('closes the link only once the sale is paid', async () => {
    const { service, carts } = setup();
    const { token } = await service.capture('OFFER1', contact(), {});
    expect(await service.resolveToken(token)).not.toBeNull();
    carts[0].recoveredTransactionId = 'tx';
    expect(await service.resolveToken(token)).toBeNull();
  });

  it('links only a sale of the same offer', async () => {
    const { service, carts, prisma } = setup();
    const { token } = await service.capture('OFFER1', contact(), {});
    const sale = { transactionId: 'tx', chargeId: 'charge', method: 'PIX' };
    await service.linkSale(prisma as never, token, {
      ...sale,
      offerId: 'another',
    });
    expect(carts[0].transactionId).toBeUndefined();
    await service.linkSale(prisma as never, token, {
      ...sale,
      offerId: 'offer',
    });
    expect(carts[0].transactionId).toBe('tx');
  });

  it('brings the first message to 10 minutes after a declined card', async () => {
    const { service, carts, prisma, sequenceUpdates } = setup();
    const { token } = await service.capture('OFFER1', contact(), {});
    await service.linkSale(prisma as never, token, {
      offerId: 'offer',
      transactionId: 'tx',
      chargeId: 'charge',
      method: 'CREDIT_CARD',
    });
    const now = new Date('2026-12-30T15:00:00Z');
    await service.updateStep('tx', 'CARD_DECLINED', now);
    const due = new Date('2026-12-30T15:10:00Z');
    expect(carts[0].step).toBe('CARD_DECLINED');
    expect(sequenceUpdates).toEqual([
      {
        where: {
          cartId: 'cart-1',
          state: 'ACTIVE',
          nextStep: 1,
          nextStepAt: { gt: due },
        },
        data: { nextStepAt: due },
      },
    ]);
  });
});
