import { Prisma } from '@prisma/client';
import {
  recoveryPayerShares,
  recoveryShareAmount,
  settleRecovery,
} from './recovery-settlement';

describe('recoveryShareAmount', () => {
  it('takes 50% of the seller net, floored to the cent', () => {
    expect(recoveryShareAmount(new Prisma.Decimal(70), 5000).toString()).toBe(
      '35',
    );
    expect(
      recoveryShareAmount(new Prisma.Decimal('70.01'), 5000).toString(),
    ).toBe('35');
    expect(
      recoveryShareAmount(new Prisma.Decimal('99.99'), 3333).toString(),
    ).toBe('33.32');
  });

  it('returns zero for zero share or zero net', () => {
    expect(recoveryShareAmount(new Prisma.Decimal(100), 0).toString()).toBe(
      '0',
    );
    expect(recoveryShareAmount(new Prisma.Decimal(0), 5000).toString()).toBe(
      '0',
    );
  });

  it('never exceeds the seller net', () => {
    expect(recoveryShareAmount(new Prisma.Decimal(10), 10000).toString()).toBe(
      '10',
    );
  });
});

describe('recoveryPayerShares', () => {
  it('charges each cart line seller on its own net, skipping the beneficiary', () => {
    const snapshot = {
      basis: 'NET' as const,
      version: 0,
      product: 'ofertas' as const,
      productId: 'cart-id',
      ownerUserId: 'platform-owner',
      participants: [],
      lines: [
        {
          basis: 'NET' as const,
          version: 0,
          product: 'ofertas' as const,
          productId: 'offer-a',
          ownerUserId: 'seller-a',
          participants: [],
          amountCents: 6000,
        },
        {
          basis: 'NET' as const,
          version: 0,
          product: 'ofertas' as const,
          productId: 'offer-b',
          ownerUserId: 'seller-b',
          participants: [],
          amountCents: 4000,
        },
      ],
    };
    const shares = recoveryPayerShares(
      { coproduction: snapshot },
      new Prisma.Decimal(100),
      5000,
      'admin',
      'platform-owner',
    );
    expect(shares.map((s) => [s.payerUserId, s.amount.toString()])).toEqual([
      ['seller-a', '30'],
      ['seller-b', '20'],
    ]);
  });

  it('does not charge the admin when the admin is a seller and applies to a single payer', () => {
    expect(
      recoveryPayerShares(null, new Prisma.Decimal(70), 5000, 'admin', 'admin'),
    ).toEqual([]);
    expect(
      recoveryPayerShares(
        null,
        new Prisma.Decimal(70),
        5000,
        'admin',
        'seller',
      ).map((s) => [s.payerUserId, s.amount.toString()]),
    ).toEqual([['seller', '35']]);
  });
});

describe('settleRecovery', () => {
  const now = new Date('2026-12-30T15:00:00Z');
  const hoursAgo = (hours: number) =>
    new Date(now.getTime() - hours * 3600_000);

  async function pay(
    sentAt: Date | null,
    over: { status?: string; shareBps?: number | null } = {},
  ) {
    const sequence: Record<string, unknown> = {
      id: 'seq',
      state: 'PAUSED',
      recoveryShareBps: over.shareBps === undefined ? 5000 : over.shareBps,
      beneficiaryUserId: 'admin',
    };
    const cart: Record<string, unknown> = { id: 'cart' };
    const logs: { userId: string; balanceDelta: Prisma.Decimal }[] = [];
    const wallet = {
      balance: new Prisma.Decimal(0),
      lockedBalance: new Prisma.Decimal(0),
    };
    const tx = {
      checkoutCart: {
        findFirst: async () => cart,
        update: async ({ data }: any) => Object.assign(cart, data),
      },
      recoverySequence: {
        findFirst: async () => sequence,
        update: async ({ data }: any) => Object.assign(sequence, data),
      },
      recoveryMessage: {
        findFirst: async ({ where }: any) =>
          sentAt && sentAt <= where.sentAt.lte && sentAt >= where.sentAt.gte
            ? { id: 'message' }
            : null,
      },
      transaction: { findUnique: async () => null },
      wallet: {
        findUnique: async () => wallet,
        findUniqueOrThrow: async () => wallet,
      },
      balanceLog: {
        create: async ({ data }: any) => {
          logs.push(data);
          return data;
        },
      },
      $executeRaw: async () => 1,
      $queryRaw: async () => [],
    };
    await settleRecovery(
      tx as never,
      {
        id: 'tx',
        userId: 'seller',
        status: over.status ?? 'PENDING',
        settlementBasis: 'FINAL_NET',
        netAmount: new Prisma.Decimal(70),
        financialSnapshot: null,
        platformTag: null,
        paidAt: null,
        // The PIX was issued two days before the message.
        updatedAt: hoursAgo(48),
      } as never,
      'COMPLETED',
      'TEST',
      now,
    );
    return {
      cart,
      sequence,
      shares: Object.fromEntries(
        logs.map((l) => [l.userId, Number(l.balanceDelta)]),
      ),
    };
  }

  it('shares a PIX issued before the message and paid after it, even when paused', async () => {
    const { cart, sequence, shares } = await pay(hoursAgo(1));
    expect(shares).toEqual({ admin: 35, seller: -35 });
    expect(sequence.state).toBe('CONVERTED');
    expect(cart.recoveredTransactionId).toBe('tx');
  });

  it('gives no share after 7 days or without an accepted message', async () => {
    for (const sentAt of [hoursAgo(7 * 24 + 1), null]) {
      const { sequence, shares } = await pay(sentAt);
      expect(shares).toEqual({});
      expect(sequence.state).toBe('STOPPED');
      expect(sequence.endedReason).toBe('already_purchased');
    }
  });

  it('a mediation won later neither creates a share nor fails', async () => {
    const { shares, sequence } = await pay(hoursAgo(1), {
      status: 'IN_MEDIATION',
    });
    expect(shares).toEqual({});
    expect(sequence.state).toBe('PAUSED');
  });
});
