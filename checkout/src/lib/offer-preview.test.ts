import { describe, expect, test } from 'bun:test';
import { parseOfferPreviewDraft } from './offer-preview';

const pricing = {
  options: [
    {
      installments: 1,
      totalAmount: 10,
      installmentAmount: 10,
      interestAmount: 0,
    },
  ],
  pixAmount: 10,
  debitAmount: 10,
};
const draft = (extra: Record<string, unknown> = {}, bump: object = {}) => ({
  type: 'payment-link-preview:draft',
  version: 1,
  draft: {
    code: 'preview',
    name: 'Kit',
    description: '',
    amountCents: 1000,
    acceptedMethods: ['PIX'],
    maxInstallments: 1,
    renewalMode: 'NONE',
    intervalType: 'MONTH',
    intervalCount: 1,
    trialDays: 0,
    pricing,
    bumps: [
      { role: 'BUMP', name: 'B', description: null, amountCents: 100, ...bump },
    ],
    ...extra,
  },
});

describe('offer preview parser', () => {
  test('accepts productId, legacy offerId and code for bumps, normalizing to code', () => {
    for (const key of ['productId', 'offerId', 'code']) {
      const parsed = parseOfferPreviewDraft(draft({}, { [key]: 'x1' }));
      expect(parsed?.bumps?.[0].code).toBe('x1');
    }
    expect(parseOfferPreviewDraft(draft({}, {}))).toBeNull();
  });

  test('products are optional and validated', () => {
    expect(
      parseOfferPreviewDraft(draft({}, { productId: 'p' })),
    ).not.toBeNull();
    const withProducts = draft(
      {
        products: [
          {
            name: 'A',
            description: null,
            amountCents: 600,
            originalAmountCents: 900,
          },
        ],
        originalAmountCents: 1500,
      },
      { productId: 'p' },
    );
    expect(parseOfferPreviewDraft(withProducts)?.products).toHaveLength(1);
    expect(
      parseOfferPreviewDraft(
        draft({ products: [{ name: 1 }] }, { productId: 'p' }),
      ),
    ).toBeNull();
    expect(
      parseOfferPreviewDraft(draft({ extra: 1 }, { productId: 'p' })),
    ).toBeNull();
  });
});
