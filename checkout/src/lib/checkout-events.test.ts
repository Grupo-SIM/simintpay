import { describe, expect, it } from 'bun:test';
import {
  chargeEvents,
  consentAllows,
  funnelOrder,
  isPaidStatus,
  mainOrder,
  parseTrackingSettings,
  paymentEventId,
  urlWithoutBuyer,
} from './checkout-events';
import type { PublicBump, PublicOffer } from './offer-checkout-model';
import { checkoutTracking } from './payment-tracking';

const offer = { code: 'OFERTA', amountCents: 10000 } as PublicOffer;
const bump = { code: 'p-2', amountCents: 1990 } as PublicBump;

describe('checkout events', () => {
  it('a missing or malformed answer means no tracking', () => {
    for (const bad of [null, {}, { data: { pixels: [], events: [] } }])
      expect(parseTrackingSettings(bad)).toBeNull();
    expect(
      parseTrackingSettings({
        data: {
          pixels: [{ pixelId: '<x>' }, { pixelId: '12345' }],
          events: [],
        },
      }),
    ).toEqual({
      pixels: [{ pixelId: '12345' }],
      events: [],
      consentMode: 'granted-only',
    });
  });

  it('consent: refusal never sends, silence only in unless-rejected', () => {
    expect(consentAllows('granted-only', undefined)).toBe(false);
    expect(consentAllows('granted-only', 'granted')).toBe(true);
    expect(consentAllows('unless-rejected', undefined)).toBe(true);
    expect(consentAllows('unless-rejected', 'rejected')).toBe(false);
  });

  it('removes the buyer data from the address and keeps the rest', () => {
    expect(
      urlWithoutBuyer(
        'https://c.test/?oferta=A&document=12345678909&email=a@b.co&name=M&phone=1&aff=XYZ',
      ),
    ).toBe('https://c.test/?oferta=A&aff=XYZ');
    expect(urlWithoutBuyer('https://c.test/?oferta=A')).toBeNull();
  });

  it('charge outcome to events; Purchase only when settled', () => {
    expect(chargeEvents('pix', 'pending')).toEqual([
      'AddPaymentInfo',
      'PixGerado',
    ]);
    expect(chargeEvents('credit_card', 'paid')).toEqual([
      'AddPaymentInfo',
      'Purchase',
    ]);
    expect(chargeEvents('credit_card', 'declined')).toEqual([
      'AddPaymentInfo',
      'CartaoRecusado',
    ]);
    expect(chargeEvents('credit_card', 'pending')).toEqual(['AddPaymentInfo']);
    expect(isPaidStatus('processing')).toBe(false);
    expect(paymentEventId('Purchase', 'tx')).toBe('purchase_tx');
  });

  it('orders carry the same items and ids as the server', () => {
    const charge = { transactionId: 'tx', method: 'pix', amount: 119.9 };
    expect(mainOrder(offer, [bump], charge, 'pro').data).toMatchObject({
      value: 119.9,
      content_ids: ['pro', 'p-2'],
      num_items: 2,
      order_id: 'tx',
    });
    expect(funnelOrder(bump, 'upsell', charge).data).toMatchObject({
      content_ids: ['p-2'],
      content_category: 'upsell',
    });
  });

  it('reads consent, test and content id from the link, dropping invalid values', () => {
    expect(checkoutTracking('?consent=granted&test=1&cid=pro')).toEqual({
      consent: 'granted',
      test: '1',
      cid: 'pro',
    });
    expect(checkoutTracking('?renewal=1&ic=1')).toEqual({
      renewal: '1',
      ic: '1',
    });
    expect(
      checkoutTracking('?consent=sim&renewal=x&test=true&cid=a%20b'),
    ).toEqual({});
    expect(checkoutTracking('?src=anuncio01&vid=visitante-42')).toEqual({
      src: 'anuncio01',
      vid: 'visitante-42',
    });
  });

  it('uses baseAmount (without interest, with voucher) and keeps item_price sum aligned, plus pixelIds', () => {
    const order = mainOrder(
      offer,
      [bump],
      {
        transactionId: 'tx-2',
        method: 'credit_card',
        amount: 130.5,
        baseAmount: 95.92,
        pixelIds: ['11111'],
      },
      'pro',
    );
    expect(order.pixelIds).toEqual(['11111']);
    expect(order.data.value).toBe(95.92);
    const contents = order.data.contents as { item_price: number }[];
    const sum = contents.reduce(
      (s, c) => s + Math.round(c.item_price * 100),
      0,
    );
    expect(sum).toBe(9592);
  });
});
