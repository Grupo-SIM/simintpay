import { describe, expect, test } from 'bun:test';
import { OfferService } from './offer.service';

const offer = (id: string, code: string, amountCents: number) => ({
  id,
  code,
  ownerUserId: 'u1',
  name: code,
  description: null,
  amountCents,
  currency: 'BRL',
  fulfillment: null,
  updatedAt: new Date(0),
  renewalMode: 'NONE',
  isActive: true,
  expiresAt: null,
});

const offers: Record<string, ReturnType<typeof offer>> = {
  b1: offer('b1', 'B1', 2000),
  up: offer('up', 'UP', 5000),
  dn: offer('dn', 'DN', 3000),
};
for (let i = 0; i < 6; i++) offers[`x${i}`] = offer(`x${i}`, `X${i}`, 1000);

function service() {
  const prisma: any = {
    offer: {
      findMany: async ({ where }: any) =>
        Object.values(offers).filter((o) => where.id.in.includes(o.id)),
    },
  };
  return new OfferService(prisma, {} as any) as any;
}

const check = (bumps: unknown[]) =>
  service().checkFulfillment({ bumps }, 'u1', 'main');

describe('checkFulfillment funnel write rules', () => {
  test('accepts extras and keeps them in the persisted JSON', async () => {
    const out: any = await check([
      {
        offerId: 'b1',
        role: 'BUMP',
        headline: 'Leve junto',
        originalAmountCents: 4000,
      },
      { offerId: 'up', role: 'UPSELL', countdownSeconds: 300, isActive: false },
    ]);
    expect(out.bumps[0]).toEqual({
      offerId: 'b1',
      role: 'BUMP',
      headline: 'Leve junto',
      originalAmountCents: 4000,
    });
    expect(out.bumps[1]).toMatchObject({
      countdownSeconds: 300,
      isActive: false,
    });
  });

  test('legacy entries without extras stay valid', async () => {
    const out: any = await check([{ offerId: 'b1', role: 'BUMP' }]);
    expect(out.bumps).toEqual([{ offerId: 'b1', role: 'BUMP' }]);
  });

  test('original price must exceed the bump offer price', async () => {
    await expect(
      check([{ offerId: 'b1', role: 'BUMP', originalAmountCents: 2000 }]),
    ).rejects.toThrow('maior que o preço');
    await expect(
      check([{ offerId: 'b1', role: 'BUMP', originalAmountCents: 2001 }]),
    ).resolves.toBeDefined();
  });

  test('accepts several upsells/downsells but rejects downsell without upsell', async () => {
    await expect(
      check([
        { offerId: 'up', role: 'UPSELL' },
        { offerId: 'b1', role: 'UPSELL' },
      ]),
    ).resolves.toBeDefined();
    await expect(
      check([
        { offerId: 'up', role: 'UPSELL' },
        { offerId: 'dn', role: 'DOWNSELL' },
        { offerId: 'b1', role: 'DOWNSELL' },
      ]),
    ).resolves.toBeDefined();
    await expect(check([{ offerId: 'dn', role: 'DOWNSELL' }])).rejects.toThrow(
      'Downsell exige',
    );
  });

  test('rejects countdown on BUMP and out-of-range values', async () => {
    await expect(
      check([{ offerId: 'b1', role: 'BUMP', countdownSeconds: 60 }]),
    ).rejects.toThrow('Cronômetro');
    await expect(
      check([{ offerId: 'up', role: 'UPSELL', countdownSeconds: 10 }]),
    ).rejects.toThrow('countdownSeconds');
  });

  test('accepts more than 5 order bumps', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({
      offerId: `x${i}`,
      role: 'BUMP',
    }));
    await expect(check(six)).resolves.toBeDefined();
  });
});

describe('public bumps', () => {
  const product = (id: string, name: string, extra = {}) => ({
    id,
    name,
    description: null,
    imageUrl: null,
    isActive: true,
    ownerUserId: 'u1',
    ...extra,
  });
  const item = (productId: string, role: string, over = {}) => ({
    offerId: 'main',
    productId,
    role,
    amountCents: 2000,
    originalAmountCents: null,
    headline: null,
    countdownSeconds: null,
    isActive: true,
    ...over,
  });
  const products = [
    product('p1', 'Bump'),
    product('p2', 'Up', { imageUrl: 'img' }),
    product('p3', 'Down'),
  ];
  const withFunnel = (rows: any[]) =>
    new OfferService(
      {
        offerFunnelItem: {
          findMany: async ({ where }: any) =>
            rows
              .filter((r) => where.isActive === undefined || r.isActive)
              .map((r) => ({
                ...r,
                product: products.find((p) => p.id === r.productId),
              })),
        },
      } as any,
      {} as any,
    ) as any;
  const main = { id: 'main', ownerUserId: 'u1', code: 'MAIN', currency: 'BRL' };

  test('skips inactive entries, keys items by product id and nulls non-discount original prices', async () => {
    const out = await withFunnel([
      item('p1', 'BUMP', { headline: 'Oi', originalAmountCents: 1500 }),
      item('p2', 'UPSELL', {
        amountCents: 5000,
        originalAmountCents: 9000,
        countdownSeconds: 120,
      }),
      item('p3', 'DOWNSELL', { isActive: false }),
    ]).publicBumps(main);
    expect(out.map((b: any) => b.code)).toEqual(['p1', 'p2']);
    expect(out[0]).toMatchObject({
      headline: 'Oi',
      originalAmountCents: null,
      countdownSeconds: null,
      imageUrl: null,
    });
    expect(out[1]).toMatchObject({
      headline: null,
      originalAmountCents: 9000,
      countdownSeconds: 120,
    });
    expect(out[1].imageUrl).toContain(
      '/ofertas/public/MAIN/produtos/p2/imagem',
    );
  });

  test('a BUMP never exposes a countdown', async () => {
    const out = await withFunnel([
      item('p1', 'BUMP', { countdownSeconds: 60 }),
    ]).publicBumps(main);
    expect(out[0].countdownSeconds).toBeNull();
  });
});
