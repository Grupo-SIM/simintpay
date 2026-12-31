import { Prisma } from '@prisma/client';
import {
  recoveryPayerShares,
  recoveryShareAmount,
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
