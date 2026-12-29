import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { PrismaUserRepository } from '../src/infrastructure/database/repositories/prisma-user.repository';
import { OfferService } from '../src/modules/offer/offer.service';
import { ProductService } from '../src/modules/offer/product.service';
import { PlatformCatalogController } from '../src/modules/platform-core/platform-catalog.controller';

const url = process.env.OFFER_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = db ? test : test.skip;

let catalog: PlatformCatalogController;
let offers: OfferService;
let req: { platformContext: any };
const seller = { id: '', role: 'USER' };
const tag = `MKT${Date.now()}`;

async function user() {
  const id = crypto.randomUUID();
  return db!.user.create({
    data: {
      id,
      name: 'Conta',
      email: `${id}@test.dev`,
      password: 'x',
      clientStatus: 'APPROVED',
    },
  });
}

beforeAll(async () => {
  if (!db) return;
  process.env.SIMPAY_CHECKOUT_URL = 'https://checkout.test/';
  const users = new PrismaUserRepository(db as never);
  offers = new OfferService(db as never, users);
  const products = new ProductService(db as never, {} as never, users);
  catalog = new PlatformCatalogController(
    db as never,
    {
      get: (type: unknown) => (type === OfferService ? offers : products),
    } as never,
  );
  const owner = await user();
  const platform = await db.platform.create({
    data: { tag, name: tag, ownerUserId: owner.id },
  });
  req = {
    platformContext: {
      id: platform.id,
      tag,
      ownerUserId: owner.id,
      acquirer: platform.acquirer,
    },
  };
  for (const externalMerchantId of ['seller', 'other']) {
    const account = await user();
    if (externalMerchantId === 'seller') seller.id = account.id;
    await db.integrationMerchant.create({
      data: {
        integrationKey: `platform:${platform.id}`,
        externalMerchantId,
        cnpj: `${externalMerchantId}-${account.id}`.slice(0, 14),
        legalName: externalMerchantId,
        userId: account.id,
      },
    });
  }
});
afterAll(async () => {
  await db?.$disconnect();
});

const product = (key: string, amountCents = 3000, merchant = 'seller') =>
  catalog.createProduct(req, merchant, key, { name: key, amountCents });
const pix = { acceptedMethods: ['PIX' as const], maxInstallments: 1 };

run('the seller, not the platform owner, owns the offer', async () => {
  const [book, bump, upsell, downsell] = await Promise.all(
    ['livro', 'bump', 'upsell', 'downsell'].map((key) => product(key)),
  );
  const body = {
    ...pix,
    name: 'Livro',
    products: [{ productId: book.data.id }],
    funnel: [
      { productId: bump.data.id, role: 'BUMP' as const },
      { productId: upsell.data.id, role: 'UPSELL' as const },
      { productId: downsell.data.id, role: 'DOWNSELL' as const },
    ],
  };
  const created = await catalog.createOffer(req, 'seller', 'oferta', body);
  expect(created.data).toMatchObject({
    ownerUserId: seller.id,
    platformTag: tag,
    amountCents: 3000,
  });
  expect(created.data.funnel.map((f) => f.role)).toEqual([
    'BUMP',
    'UPSELL',
    'DOWNSELL',
  ]);
  expect(created.checkoutUrl).toBe(
    `https://checkout.test/?oferta=${created.data.code}`,
  );

  const updated = await catalog.updateOffer(req, 'seller', created.data.id, {
    funnel: [],
  });
  expect(updated.data).toMatchObject({ ownerUserId: seller.id, funnel: [] });
});

run(
  'repeating a creation, even at the same time, returns one record',
  async () => {
    const results = await Promise.all([product('mesmo'), product('mesmo')]);
    expect(results[0].data.id).toBe(results[1].data.id);
    const other = await product('mesmo', 3000, 'other');
    expect(other.data.id).not.toBe(results[0].data.id);
  },
);

run('a merchant cannot reach another merchant catalog', async () => {
  const mine = await product('privado');
  await expect(catalog.getProduct(req, 'other', mine.data.id)).rejects.toThrow(
    'Produto não encontrado',
  );
  await expect(
    catalog.createOffer(req, 'other', 'roubo', {
      ...pix,
      name: 'Roubo',
      products: [{ productId: mine.data.id, amountCents: 3000 }],
    }),
  ).rejects.toThrow('outro titular');
  await expect(
    catalog.getProduct(req, 'desconhecido', mine.data.id),
  ).rejects.toThrow('Comerciante não associado');
});

run('personal offers of the seller stay out of the platform', async () => {
  const personal = await offers.create(seller, {
    ...pix,
    name: 'Pessoal',
    amountCents: 3000,
  });
  await expect(
    catalog.updateOffer(req, 'seller', personal.id, { name: 'x' }),
  ).rejects.toThrow('Oferta não encontrada');
});

run(
  'the seller can edit the offer in the panel, but not claim a platform',
  async () => {
    const book = await product('painel');
    const { data } = await catalog.createOffer(req, 'seller', 'painel', {
      ...pix,
      name: 'Painel',
      products: [{ productId: book.data.id }],
    });
    const saved = await offers.update(seller, data.id, {
      name: 'Novo nome',
      platformTag: tag,
      ownerUserId: seller.id,
    });
    expect(saved).toMatchObject({ name: 'Novo nome', platformTag: tag });
    await expect(
      offers.create(seller, {
        ...pix,
        name: 'Direta',
        amountCents: 3000,
        platformTag: tag,
      }),
    ).rejects.toThrow();
  },
);
