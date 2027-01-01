import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { PrismaUserRepository } from '../src/infrastructure/database/repositories/prisma-user.repository';
import { AffiliateService } from '../src/modules/affiliate/affiliate.service';
import { affiliateNames } from '../src/modules/affiliate/affiliate-names';
import { captureAffiliate } from '../src/modules/affiliate/affiliate-capture';
import { CoproductionService } from '../src/modules/coproduction/coproduction.service';
import { OfferService } from '../src/modules/offer/offer.service';
import { ProductService } from '../src/modules/offer/product.service';
import { PlatformSalesEventsService } from '../src/modules/platform-core/platform-sales-events.service';
import { encryptPlatformSecret } from '../src/modules/platform-integrations/platform-secrets';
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
      get: (type: unknown) =>
        type === OfferService
          ? offers
          : type === AffiliateService
            ? new AffiliateService(
                db as never,
                new CoproductionService(db as never),
              )
            : products,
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

const bookOffer = async (key: string) => {
  const book = await product(key);
  const offer = await catalog.createOffer(req, 'seller', key, {
    ...pix,
    name: key,
    products: [{ productId: book.data.id }],
  });
  return { book: book.data, offer: offer.data };
};
const sale = (offerId: string, aff: string, buyerEmail = 'b@test.dev') =>
  captureAffiliate(db!, null, {
    product: 'ofertas',
    productId: offerId,
    ownerUserId: seller.id,
    platformTag: tag,
    tracking: { aff },
    buyerEmail,
  });

const joinOffer = (offerId: string, merchantId = 'other') =>
  catalog.joinOffer(req, 'seller', offerId, { merchantId });

run('an affiliate sells only the books it joined', async () => {
  const [joined, notJoined, closed] = await Promise.all(
    ['aderido', 'nao-aderido', 'fechado'].map(bookOffer),
  );
  for (const { offer } of [joined, notJoined])
    await catalog.setAffiliation(req, 'seller', offer.id, {
      percentageBps: 1000,
    });
  const [first, again] = await Promise.all([
    joinOffer(joined.offer.id),
    joinOffer(joined.offer.id),
  ]);
  const { code } = first.data;
  expect(again.data.code).toBe(code);
  expect((await sale(joined.offer.id, code))?.affiliate).toMatchObject({
    percentageBps: 1000,
    level: 'offer',
  });
  expect(await sale(notJoined.offer.id, code)).toBeNull();
  await expect(joinOffer(closed.offer.id)).rejects.toThrow('fechada');

  // The percentage belongs to the book: changing it changes for who already joined.
  await catalog.setAffiliation(req, 'seller', joined.offer.id, {
    percentageBps: 3000,
  });
  expect((await sale(joined.offer.id, code))?.affiliate).toMatchObject({
    percentageBps: 3000,
  });
  await catalog.setAffiliation(req, 'seller', joined.offer.id, {
    percentageBps: null,
  });
  expect(await sale(joined.offer.id, code)).toBeNull();
  expect(
    await affiliateNames(db!, req.platformContext.id, [code]),
  ).toHaveLength(1);
});

run('a merchant lists the books it promotes, with one code each', async () => {
  const [first, second, other] = await Promise.all(
    ['lista-1', 'lista-2', 'lista-3'].map(bookOffer),
  );
  for (const { offer } of [first, second, other])
    await catalog.setAffiliation(req, 'seller', offer.id, {
      percentageBps: 1500,
    });
  const codes = [
    (await joinOffer(first.offer.id)).data.code,
    (await joinOffer(second.offer.id)).data.code,
  ];
  const mine = async (merchant = 'other') =>
    (await catalog.affiliations(req, merchant)).data.filter((a) =>
      [first, second, other].some(({ offer }) => offer.id === a.offerId),
    );
  expect(
    new Map((await mine()).map((a) => [a.offerId, [a.code, a.percentageBps]])),
  ).toEqual(
    new Map([
      [first.offer.id, [codes[0], 1500]],
      [second.offer.id, [codes[1], 1500]],
    ]),
  );
  expect(await mine('seller')).toEqual([]);

  // A closed offer pays nobody, so it leaves the list.
  await catalog.setAffiliation(req, 'seller', first.offer.id, {
    percentageBps: null,
  });
  expect((await mine()).map((a) => a.offerId)).toEqual([second.offer.id]);
  await expect(catalog.affiliations(req, 'ninguem')).rejects.toThrow(
    'Comerciante não associado',
  );
});

run('a seller cannot join the own book', async () => {
  const { offer } = await bookOffer('proprio');
  await catalog.setAffiliation(req, 'seller', offer.id, {
    percentageBps: 1000,
  });
  await expect(joinOffer(offer.id, 'seller')).rejects.toThrow('Proprietário');
});

run('coproducers plus the affiliate never pass 100%', async () => {
  const { offer } = await bookOffer('limite');
  const partner = await user();
  await catalog.setAffiliation(req, 'seller', offer.id, {
    percentageBps: 2000,
  });
  await joinOffer(offer.id);
  await new CoproductionService(db as never).save(
    seller.id,
    'ofertas',
    offer.id,
    {
      version: 0,
      mode: 'OWN',
      basis: 'NET',
      participants: [{ email: partner.email, percentageBps: 8000 }],
    },
  );
  await expect(
    catalog.setAffiliation(req, 'seller', offer.id, { percentageBps: 3000 }),
  ).rejects.toThrow('limite de 100%');
});

run('another merchant cannot change the percentage', async () => {
  const { offer } = await bookOffer('alheio');
  await expect(
    catalog.setAffiliation(req, 'other', offer.id, { percentageBps: 1 }),
  ).rejects.toThrow('Oferta não encontrada');
});

run(
  'the platform hears about its merchants sales, and only those',
  async () => {
    process.env.PLATFORM_CONFIG_ENCRYPTION_KEY = 'a'.repeat(64);
    const platformId = req.platformContext.id;
    await db!.platformIntegration.createMany({
      data: [
        {
          platformId,
          key: 'WEBHOOK_SECRET',
          encryptedValue: encryptPlatformSecret('segredo'),
        },
        { platformId, key: 'WEBHOOK_URL', url: 'https://ebook.test/webhook' },
      ],
    });
    const { book, offer } = await bookOffer('vendido');
    const transaction = (offerId?: string) =>
      db!.transaction.create({
        data: {
          userId: seller.id,
          offerId,
          amount: 30,
          netAmount: 27,
          status: 'COMPLETED',
          paymentMethod: 'PIX',
          platformTag: tag,
          customerEmail: 'comprador@test.dev',
        } as never,
      });
    const sold = await transaction(offer.id);
    const unrelated = await transaction();
    await db!.charge.create({
      data: {
        offerId: offer.id,
        ownerUserId: seller.id,
        amountCents: 3000,
        currency: 'BRL',
        method: 'PIX',
        transactionId: sold.id,
        snapshot: {
          items: [
            {
              role: 'MAIN',
              offerId: offer.id,
              productId: book.id,
              title: 'vendido',
              amountCents: 3000,
            },
          ],
        },
      } as never,
    });
    await new PlatformSalesEventsService(db as never).capture();
    const { events } = await new PlatformSalesEventsService(
      db as never,
    ).history(req.platformContext, '');
    const approved = (events as any[]).filter(
      (e) => e.event === 'purchase_approved',
    );
    expect(approved.map((e) => e.orderId)).toEqual([sold.id]);
    expect(approved[0]).toMatchObject({
      offerId: offer.id,
      customerEmail: 'comprador@test.dev',
      items: [{ tipo: 'PRINCIPAL', productId: book.id }],
    });
    expect(approved.some((e) => e.orderId === unrelated.id)).toBe(false);
  },
);
