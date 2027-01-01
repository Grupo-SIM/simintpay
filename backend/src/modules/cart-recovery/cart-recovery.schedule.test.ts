import {
  brazilOffsetForPhone,
  canonicalPhone,
  controlBucket,
  isOptOutMessage,
  isWithinWindow,
  nextWindowTime,
  phoneHash,
  phoneVariants,
  sendBudget,
} from './cart-recovery.schedule';

describe('cart recovery schedule helpers', () => {
  it('normalizes Brazilian phones with or without country code', () => {
    expect(canonicalPhone('(11) 99999-9999')).toBe('11999999999');
    expect(canonicalPhone('5511999999999')).toBe('11999999999');
    expect(phoneVariants('11999999999')).toEqual([
      '11999999999',
      '5511999999999',
    ]);
    expect(phoneHash('+55 11 99999-9999')).toBe(phoneHash('11999999999'));
  });

  it('estimates the UTC offset from the DDD', () => {
    expect(brazilOffsetForPhone('11999999999')).toBe(-3);
    expect(brazilOffsetForPhone('65999999999')).toBe(-4);
    expect(brazilOffsetForPhone('68999999999')).toBe(-5);
  });

  it('only sends between 9h and 20h local time', () => {
    // 12:00 UTC = 09:00 in UTC-3
    expect(isWithinWindow(new Date('2026-12-30T12:00:00Z'), -3, 9, 20)).toBe(
      true,
    );
    // 22:30 UTC = 19:30 local
    expect(isWithinWindow(new Date('2026-12-30T22:30:00Z'), -3, 9, 20)).toBe(
      true,
    );
    // 23:00 UTC = 20:00 local -> outside
    expect(isWithinWindow(new Date('2026-12-30T23:00:00Z'), -3, 9, 20)).toBe(
      false,
    );
  });

  it('moves a night message to the next window start', () => {
    // 02:00 UTC = 23:00 local -> next day 09:00 local = 12:00 UTC
    const next = nextWindowTime(new Date('2026-12-30T02:00:00Z'), -3, 9, 20);
    expect(next.toISOString()).toBe('2026-12-30T12:00:00.000Z');
    // 10:00 UTC = 07:00 local -> same day 09:00 local = 12:00 UTC
    expect(
      nextWindowTime(new Date('2026-12-30T10:00:00Z'), -3, 9, 20).toISOString(),
    ).toBe('2026-12-30T12:00:00.000Z');
    // Already inside the window stays put
    const inside = new Date('2026-12-30T15:00:00Z');
    expect(nextWindowTime(inside, -3, 9, 20)).toBe(inside);
  });

  it('detects opt-out replies regardless of accents or case', () => {
    expect(isOptOutMessage('PARAR')).toBe(true);
    expect(isOptOutMessage('não quero mais')).toBe(true);
    expect(isOptOutMessage('quero saber o preço')).toBe(false);
  });

  it('keeps control buckets stable and within 0-99', () => {
    for (let i = 0; i < 50; i++) {
      const bucket = controlBucket(`cart-${i}`);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThan(100);
      expect(controlBucket(`cart-${i}`)).toBe(bucket);
    }
  });

  it('matches WhatsApp ids without the ninth digit to the checkout phone', () => {
    expect(canonicalPhone('551199999999')).toBe('11999999999');
    expect(phoneHash('551199999999')).toBe(phoneHash('11999999999'));
    expect(phoneVariants('551199999999')).toContain('11999999999');
    expect(canonicalPhone('1133334444')).toBe('1133334444');
  });

  it('never lets a batch exceed what is left of the hour or of the day', () => {
    expect(sendBudget(19, 19, 20)).toBe(1);
    expect(sendBudget(0, 97, 20)).toBe(3);
    expect(sendBudget(0, 0, 20)).toBe(20);
    expect(sendBudget(25, 25, 20)).toBe(0);
  });
});
