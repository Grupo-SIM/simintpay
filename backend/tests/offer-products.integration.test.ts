import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { PrismaUserRepository } from '../src/infrastructure/database/repositories/prisma-user.repository';
import { OfferService } from '../src/modules/offer/offer.service';
import { ProductService } from '../src/modules/offer/product.service';

const url = process.env.OFFER_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = db ? test : test.skip;
let offers: OfferService;
let products: ProductService;
let seller: { id: string; role: string };
let other: { id: string; role: string };

async function user(role: 'USER' | 'ADMIN') {
  const created = await db!.user.create({
    data: {
      name: role,
      email: `${role.toLowerCase()}-${crypto.randomUUID()}@test.dev`,
      password: 'x',
      role,
      clientStatus: role === 'ADMIN' ? null : 'APPROVED',
    },
  });
  return { id: created.id, role: created.role };
}

beforeAll(async () => {
  if (!db) return;
  const users = new PrismaUserRepository(db as never);
  offers = new OfferService(db as never, users);
  products = new ProductService(db as never, {} as never, users);
  seller = await user('USER');
  other = await user('USER');
});
afterAll(async () => {
  await db?.$disconnect();
});

const base = { acceptedMethods: ['PIX' as const], maxInstallments: 1 };

run('a single name + amount creates the product automatically', async () => {
  const offer = await offers.create(seller, {
    ...base,
    name: 'Curso simples',
    amountCents: 4990,
    fulfillment: {
      emailBody: 'Obrigado',
      redirectUrl: 'https://example.com/ok',
    },
  });
  const detail = await offers.getDetail(seller, offer.id);
  expect(detail.amountCents).toBe(4990);
  expect(detail.products).toHaveLength(1);
  expect(detail.products[0]).toMatchObject({
    name: 'Curso simples',
    amountCents: 4990,
  });
  const product = await db!.product.findFirstOrThrow({
    where: { ownerUserId: seller.id, name: 'Curso simples' },
  });
  expect(product).toMatchObject({
    emailBody: 'Obrigado',
    redirectUrl: 'https://example.com/ok',
  });
  // O espelho legado continua legível pelos adaptadores.
  expect(detail.fulfillment).toMatchObject({ emailBody: 'Obrigado' });
});

run(
  'an offer sums its items and reuses products across offers and funnels',
  async () => {
    const shared = await products.create(seller, {
      name: 'Ebook compartilhado',
    });
    const a = await offers.create(seller, {
      ...base,
      name: 'Pacote A',
      products: [
        { productId: shared.id, amountCents: 3000, originalAmountCents: 5000 },
        { name: 'Aula bônus', amountCents: 2000 },
      ],
      funnel: [{ role: 'BUMP', name: 'Checklist', amountCents: 1000 }],
    });
    expect(a.amountCents).toBe(5000);
    const b = await offers.create(seller, {
      ...base,
      name: 'Pacote B',
      products: [{ productId: shared.id, amountCents: 1500 }],
      funnel: [{ role: 'UPSELL', name: 'Mentoria', amountCents: 9000 }],
    });
    expect(b.amountCents).toBe(1500);

    const detail = await offers.getDetail(seller, a.id);
    expect(
      detail.products.map((p) => [
        p.name,
        p.amountCents,
        p.originalAmountCents,
      ]),
    ).toEqual([
      ['Ebook compartilhado', 3000, 5000],
      ['Aula bônus', 2000, null],
    ]);
    expect(detail.funnel.map((f) => [f.role, f.name, f.amountCents])).toEqual([
      ['BUMP', 'Checklist', 1000],
    ]);
    // O mesmo produto está nas duas ofertas, cada uma com o próprio preço.
    const links = await db!.offerProduct.findMany({
      where: { productId: shared.id },
      orderBy: { amountCents: 'asc' },
    });
    expect(links.map((l) => l.amountCents)).toEqual([1500, 3000]);
  },
);

run(
  'editing items recomputes the offer price; a lone amount reprices a single-product offer',
  async () => {
    const offer = await offers.create(seller, {
      ...base,
      name: 'Edição',
      products: [
        { name: 'Um', amountCents: 1000 },
        { name: 'Dois', amountCents: 2000 },
      ],
    });
    const detail = await offers.getDetail(seller, offer.id);
    const updated = await offers.update(seller, offer.id, {
      products: [
        { productId: detail.products[0].productId, amountCents: 1200 },
        { productId: detail.products[1].productId, amountCents: 2300 },
      ],
    });
    expect(updated.amountCents).toBe(3500);
    await expect(
      offers.update(seller, offer.id, { amountCents: 999 }),
    ).rejects.toThrow('vários produtos');

    const single = await offers.create(seller, {
      ...base,
      name: 'Único',
      amountCents: 1000,
    });
    const repriced = await offers.update(seller, single.id, {
      amountCents: 1300,
    });
    expect(repriced.amountCents).toBe(1300);
    expect(
      (await offers.getDetail(seller, single.id)).products[0].amountCents,
    ).toBe(1300);
  },
);

run(
  'validation: "de" must exceed the price, no repeats, downsell needs upsell, owner scope',
  async () => {
    await expect(
      offers.create(seller, {
        ...base,
        name: 'X',
        products: [{ name: 'A', amountCents: 1000, originalAmountCents: 1000 }],
      }),
    ).rejects.toThrow('"de"');
    const foreign = await products.create(other, { name: 'Alheio' });
    await expect(
      offers.create(seller, {
        ...base,
        name: 'X',
        products: [{ productId: foreign.id, amountCents: 1000 }],
      }),
    ).rejects.toThrow('outro titular');
    await expect(
      offers.create(seller, {
        ...base,
        name: 'X',
        products: [{ name: 'A', amountCents: 1000 }],
        funnel: [{ role: 'DOWNSELL', name: 'D', amountCents: 1000 }],
      }),
    ).rejects.toThrow('Downsell exige');
    // Falha atômica: nada foi criado.
    expect(
      await db!.offer.count({ where: { ownerUserId: seller.id, name: 'X' } }),
    ).toBe(0);
    expect(
      await db!.product.count({ where: { ownerUserId: seller.id, name: 'A' } }),
    ).toBe(0);
  },
);

run(
  'legacy fulfillment.bumps converts to a funnel of the referenced offer product',
  async () => {
    const bump = await offers.create(seller, {
      ...base,
      name: 'Bump legado',
      amountCents: 1900,
    });
    const main = await offers.create(seller, {
      ...base,
      name: 'Principal legado',
      amountCents: 9000,
      fulfillment: {
        bumps: [{ offerId: bump.id, role: 'BUMP', headline: 'Leve junto' }],
      },
    });
    const detail = await offers.getDetail(seller, main.id);
    expect(detail.funnel).toHaveLength(1);
    expect(detail.funnel[0]).toMatchObject({
      role: 'BUMP',
      name: 'Bump legado',
      amountCents: 1900,
      headline: 'Leve junto',
    });
  },
);

run('the product list tells the platforms that sell each product', async () => {
  const tag = `BADGE-${crypto.randomUUID()}`.toUpperCase();
  await db!.platform.create({
    data: { tag, name: 'Plataforma da badge', ownerUserId: seller.id },
  });
  const sold = await products.create(seller, {
    name: 'Vendido na plataforma',
    amountCents: 1000,
  });
  const extra = await products.create(seller, {
    name: 'Só no funil',
    amountCents: 1000,
  });
  const unused = await products.create(seller, {
    name: 'Sem oferta',
    amountCents: 1000,
  });
  const offer = await offers.create(seller, {
    ...base,
    name: 'Oferta com plataforma',
    products: [{ productId: sold.id, amountCents: 5000 }],
    funnel: [{ role: 'BUMP', productId: extra.id, amountCents: 1000 }],
  });
  await db!.offer.update({
    where: { id: offer.id },
    data: { platformTag: tag },
  });
  const { data } = await products.list(seller, { pageSize: 100 });
  const platformsOf = (id: string) => data.find((p) => p.id === id)?.platforms;
  expect(platformsOf(sold.id)).toEqual([{ tag, name: 'Plataforma da badge' }]);
  expect(platformsOf(extra.id)).toEqual([{ tag, name: 'Plataforma da badge' }]);
  expect(platformsOf(unused.id)).toEqual([]);
});
