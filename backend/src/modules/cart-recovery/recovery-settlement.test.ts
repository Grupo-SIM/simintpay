import { Prisma } from '@prisma/client';
import { recoveryShareAmount } from './recovery-settlement';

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
