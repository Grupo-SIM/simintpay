import { describe, expect, test } from 'bun:test';
import {
  firstFunnelStep,
  funnelChargeBody,
  funnelAmount,
  nextFunnelStep,
} from './offer-funnel-model';
import type { PublicOffer } from './offer-checkout-model';

const bump = (role: 'BUMP' | 'UPSELL' | 'DOWNSELL', code: string) => ({
  code,
  role,
  name: code,
  description: null,
  amountCents: 1000,
});
const offer = (roles: ('BUMP' | 'UPSELL' | 'DOWNSELL')[]): PublicOffer => ({
  code: 'OF-1',
  name: 'Main',
  description: null,
  amountCents: 5000,
  acceptedMethods: ['PIX', 'CREDIT_CARD'],
  maxInstallments: 1,
  renewalMode: 'NONE',
  intervalType: null,
  intervalCount: null,
  bumps: roles.map((r, i) => bump(r, `B${i}`)),
});

describe('offer funnel', () => {
  test('starts on the upsell only with a paid parent and a supported method', () => {
    const o = offer(['BUMP', 'UPSELL']);
    expect(firstFunnelStep(o, 'pix', 'ch1')).toMatchObject({
      stage: 'upsell',
      bump: { code: 'B1' },
    });
    expect(firstFunnelStep(o, 'boleto', 'ch1')).toBeNull();
    expect(firstFunnelStep(o, 'pix', null)).toBeNull();
    expect(firstFunnelStep(offer(['BUMP']), 'pix', 'ch1')).toBeNull();
  });

  test('declining the upsell offers the downsell, everything else ends', () => {
    const o = offer(['UPSELL', 'DOWNSELL']);
    const upsell = firstFunnelStep(o, 'pix', 'ch1')!;
    const downsell = nextFunnelStep(o, upsell, false)!;
    expect(downsell).toMatchObject({ stage: 'downsell', bump: { code: 'B1' } });
    expect(nextFunnelStep(o, upsell, true)).toBeNull();
    expect(nextFunnelStep(o, downsell, false)).toBeNull();
    expect(nextFunnelStep(offer(['UPSELL']), upsell, false)).toBeNull();
  });

  test('a cart walks the funnel of each item, charging on its own offer', () => {
    const of = (offerCode: string, item: ReturnType<typeof bump>) => ({
      ...item,
      offerCode,
    });
    const cart: PublicOffer = {
      ...offer([]),
      cart: true,
      bumps: [
        of('A', bump('UPSELL', 'up-a')),
        of('A', bump('DOWNSELL', 'down-a')),
        of('B', bump('BUMP', 'bump-b')),
        of('C', bump('DOWNSELL', 'orphan')),
        of('D', bump('UPSELL', 'up-d')),
      ],
    };
    const seen: string[] = [];
    let step = firstFunnelStep(cart, 'pix', 'ch1');
    while (step) {
      seen.push(`${step.offerCode}:${step.bump.code}`);
      step = nextFunnelStep(cart, step, false);
    }
    expect(seen).toEqual(['A:up-a', 'A:down-a', 'D:up-d']);
    const accepted = nextFunnelStep(
      cart,
      firstFunnelStep(cart, 'pix', 'ch1')!,
      true,
    );
    expect(accepted?.bump.code).toBe('up-d');
  });

  test('charges the funnel item amount and targets the main offer with funnelProductId', () => {
    const o = offer(['UPSELL']);
    const item = o.bumps![0];
    expect(funnelAmount({ amountCents: 1990 })).toBe(19.9);
    const body = funnelChargeBody({
      method: 'pix',
      parentChargeId: 'ch1',
      funnelProductId: item.code,
      customer: { name: 'Ana', email: 'a@b.co', document: '123', phone: '1' },
    });
    expect(body.parentChargeId).toBe('ch1');
    expect(body.funnelProductId).toBe('B0');
    expect('card' in body).toBe(false);
    expect('bumpCodes' in body).toBe(false);
    const card = funnelChargeBody({
      method: 'credit_card',
      parentChargeId: 'ch1',
      funnelProductId: 'B0',
      customer: { name: 'Ana', email: 'a@b.co', document: '123', phone: '1' },
      card: { token: 't' },
    });
    expect(card.installments).toBe(1);
  });
});
