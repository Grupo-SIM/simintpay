import { CART_RECOVERY_DEFAULTS } from './cart-recovery.settings';
import { RecoveryWorker } from './cart-recovery.worker';

const now = new Date('2026-12-30T15:00:00Z');

function setup(amounts: number[], minAmountCents: number) {
  const carts = amounts.map((amountCents, i) => ({
    id: `cart-${String(i).padStart(3, '0')}`,
    offerId: 'offer',
    cartId: null,
    platformTag: null,
    sellerUserId: 'seller',
    customerPhone: `119${String(10000000 + i)}`,
    customerEmail: null,
    step: 'FORM',
    amountCents,
    createdAt: new Date(now.getTime() - 3600_000),
  }));
  const created: any[] = [];
  const queries: any[] = [];
  const prisma = {
    checkoutCart: {
      findMany: async (args: any) => {
        queries.push(args);
        const start = args.cursor
          ? carts.findIndex((c) => c.id === args.cursor.id) + 1
          : 0;
        return carts.slice(start, start + args.take);
      },
    },
    user: { findFirst: async () => ({ id: 'admin' }) },
    contactOptOut: { findUnique: async () => null },
    transaction: { findFirst: async () => null },
    recoverySequence: {
      findFirst: async () => null,
      create: async ({ data }: any) => created.push(data),
    },
  };
  const worker = new RecoveryWorker(
    prisma as never,
    {
      resolveFor: async () => ({
        effective: {
          ...CART_RECOVERY_DEFAULTS,
          controlGroupPercent: 0,
          minAmountCents,
        },
      }),
    } as never,
    {} as never,
    {} as never,
  );
  return { worker, created, queries };
}

describe('RecoveryWorker.createSequences', () => {
  it('respects the minimum cart value', async () => {
    const { worker, created } = setup([4999, 5000], 5000);
    await worker.createSequences(now);
    expect(created.map((s) => s.cartId)).toEqual(['cart-001']);
  });

  it('reaches new carts behind a full page of ineligible ones', async () => {
    const { worker, created } = setup([...Array(100).fill(100), 9000], 5000);
    await worker.createSequences(now);
    expect(created.map((s) => s.cartId)).toEqual(['cart-100']);
  });

  it('only looks at carts of the last day, so enabling it late sends no backlog', async () => {
    const { worker, queries } = setup([], 0);
    await worker.createSequences(now);
    expect(queries[0].where.createdAt.gte).toEqual(
      new Date('2026-12-29T15:00:00Z'),
    );
  });
});
