import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type TransactionStatus } from '@prisma/client';
import { useEmptyCaches } from '../src/modules/offer/offer-charge.fixture';
import { Acquirer } from '../src/core/services/acquirer.enum';
import { acquirerCapabilities } from '../src/core/services/acquirer-capabilities';
import { PrismaUserRepository } from '../src/infrastructure/database/repositories/prisma-user.repository';
import { AffiliateService } from '../src/modules/affiliate/affiliate.service';
import { markChargeSettled } from '../src/modules/billing-core/charge-settlement';
import { ExternalRefService } from '../src/modules/billing-core/external-ref.service';
import { CoproductionService } from '../src/modules/coproduction/coproduction.service';
import { MarginAffiliateService } from '../src/modules/affiliate/margin-affiliate.service';
import { OfferCheckoutService } from '../src/modules/offer/offer-checkout.service';
import {
  OfferFulfillmentService,
  PrismaFulfillmentMarkers,
} from '../src/modules/offer/offer-fulfillment.service';
import { OfferService } from '../src/modules/offer/offer.service';
import { settleFinalNet } from '../src/modules/platform-core/link-settlement';
import { applyPartialRefund } from '../src/modules/platform-core/partial-refund';
import { PlatformCartsController } from '../src/modules/platform-core/platform-carts.controller';
import { PlatformSalesEventsService } from '../src/modules/platform-core/platform-sales-events.service';
import { encryptPlatformSecret } from '../src/modules/platform-integrations/platform-secrets';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { PlatformFinanceService } from '../src/modules/unified-platform/finance/platform-finance.service';

const url = process.env.OFFER_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 30_000);

const tag = `CART${Date.now()}`;
const buyer = {
  customerName: 'Ana',
  customerEmail: 'ana@test.dev',
  customerDocument: '123.456.789-09',
};
let checkout: OfferCheckoutService;
let offers: OfferService;
let carts: PlatformCartsController;
let req: { platformContext: any };
let ownerId: string;

async function user(name = 'Pessoa') {
  return db!.user.create({
    data: {
      name,
      email: `${crypto.randomUUID()}@test.dev`,
      password: 'x',
      clientStatus: 'APPROVED',
      wallet: { create: {} },
    },
  });
}

async function book(
  sellerId: string,
  name: string,
  amountCents: number,
  over: Record<string, unknown> = {},
) {
  const offer = await db!.offer.create({
    data: {
      ownerUserId: sellerId,
      createdByUserId: sellerId,
      code: `T${crypto.randomUUID().slice(0, 9).toUpperCase()}`,
      name,
      amountCents,
      acceptedMethods: ['PIX', 'CREDIT_CARD'],
      maxInstallments: 3,
      platformTag: tag,
      ...over,
    } as never,
  });
  const product = await item(offer.id, sellerId, name, amountCents);
  return { offer, product };
}
async function item(
  offerId: string,
  sellerId: string,
  name: string,
  amountCents: number,
  role?: 'BUMP' | 'UPSELL' | 'DOWNSELL',
) {
  const product = await db!.product.create({
    data: {
      ownerUserId: sellerId,
      name,
      amountCents,
      emailBody: `Acesso de ${name}`,
    },
  });
  const data = { offerId, productId: product.id, amountCents };
  if (role) await db!.offerFunnelItem.create({ data: { ...data, role } });
  else await db!.offerProduct.create({ data });
  return product;
}

/** Affiliate listed on the offer at `bps`; returns the code. */
async function affiliate(offerId: string, sellerId: string, bps: number) {
  const service = new AffiliateService(
    db as never,
    new CoproductionService(db as never),
  );
  const person = await user('Afiliado');
  await service.setOfferDefault(sellerId, offerId, bps);
  const { code } = await service.joinOffer(sellerId, offerId, person.id);
  return { person, code };
}

const settle = (id: string, status: TransactionStatus) =>
  db!.$transaction(async (p) => {
    const row = await p.transaction.findUniqueOrThrow({ where: { id } });
    await settleFinalNet(p, row, status, 'TEST');
    await markChargeSettled(p, id, status);
  });
const balance = async (id: string) =>
  Math.round(
    Number(
      (await db!.wallet.findUnique({ where: { userId: id } }))?.balance ?? 0,
    ) * 100,
  );

beforeAll(async () => {
  if (!db) return;
  process.env.DOM_TOKEN = 'test-token';
  process.env.SIMPAY_CHECKOUT_URL = 'https://checkout.test/';
  process.env.PLATFORM_CONFIG_ENCRYPTION_KEY = 'a'.repeat(64);
  await useEmptyCaches();
  await db.acquirerCatalogue.upsert({
    where: { code: 'DOM' },
    update: {},
    create: { code: 'DOM', name: 'DOM' },
  });
  ownerId = (await user('Dono da plataforma')).id;
  const platform = await db.platform.create({
    data: {
      tag,
      name: tag,
      ownerUserId: ownerId,
      integrations: {
        create: [
          {
            key: 'WEBHOOK_SECRET',
            encryptedValue: encryptPlatformSecret('segredo'),
          },
          { key: 'WEBHOOK_URL', url: 'https://ebook.test/webhook' },
        ],
      },
    },
  });
  req = {
    platformContext: {
      id: platform.id,
      tag,
      ownerUserId: ownerId,
      acquirer: platform.acquirer,
    },
  };
  await initializePlatformRegistryCache(db as never);
  const users = new PrismaUserRepository(db as never);
  offers = new OfferService(db as never, users);
  carts = new PlatformCartsController(db as never);
  const pay = async (_t: string, input: any) => ({
    id: `dom-pay-${crypto.randomUUID()}`,
    status: 'pending',
    pixContent: '000201pix',
    qrCode: null,
    pixExpire: null,
    amount: input.amount,
  });
  checkout = new OfferCheckoutService(
    db as never,
    users,
    {
      acquirerForSlug: () => Acquirer.DOM,
      capabilitiesFor: acquirerCapabilities,
      byAcquirer: () => ({
        createPaymentLink: async () => ({ id: `l-${crypto.randomUUID()}` }),
        chargePixForLink: pay,
      }),
    } as never,
    new ExternalRefService(db as never),
  );
});
afterAll(async () => {
  await db?.$disconnect();
});

const net = async (id: string) =>
  Math.round(
    Number(
      (await db!.transaction.findUniqueOrThrow({ where: { id } })).netAmount,
    ) * 100,
  );

run(
  'one payment pays each seller, coproducer and affiliate by its own book',
  async () => {
    const [ana, bia, partner] = await Promise.all([user(), user(), user()]);
    const a = await book(ana.id, 'Livro A', 3000);
    const b = await book(bia.id, 'Livro B', 5000);
    const bump = await item(a.offer.id, ana.id, 'Bump A', 1000, 'BUMP');
    const up = await item(b.offer.id, bia.id, 'Upsell B', 2000, 'UPSELL');
    await item(b.offer.id, bia.id, 'Downsell B', 1500, 'DOWNSELL');
    const affA = await affiliate(a.offer.id, ana.id, 3000);
    const affB = await affiliate(b.offer.id, bia.id, 1000);
    await new CoproductionService(db as never).save(
      bia.id,
      'ofertas',
      b.offer.id,
      {
        version: 0,
        mode: 'OWN',
        basis: 'NET',
        participants: [{ email: partner.email, percentageBps: 2000 }],
      },
    );

    await db!.integrationMerchant.create({
      data: {
        integrationKey: `platform:${req.platformContext.id}`,
        externalMerchantId: 'afiliado-a',
        cnpj: affA.person.id.slice(0, 14),
        legalName: 'Afiliado A',
        userId: affA.person.id,
      },
    });

    // Links lose their letter case on the way; the cart keeps the real code.
    const created = await carts.create(req, {
      items: [
        { offerId: a.offer.id, affiliateCode: affA.code.toUpperCase() },
        { offerId: b.offer.id, affiliateCode: affB.code },
      ],
    });
    expect(created.data.items.map((i) => i.affiliateCode)).toEqual([
      affA.code,
      affB.code,
    ]);
    const { code } = created.data;
    expect(created.checkoutUrl).toBe(`https://checkout.test/?carrinho=${code}`);

    const page = await offers.getPublicByCode(code);
    expect(page).toMatchObject({ amountCents: 8000, renewalMode: 'NONE' });
    expect(page.products.map((p) => p.name)).toEqual(['Livro A', 'Livro B']);
    expect(page.bumps.map((x) => [x.role, x.offerCode])).toEqual([
      ['BUMP', a.offer.code],
      ['UPSELL', b.offer.code],
      ['DOWNSELL', b.offer.code],
    ]);
    expect((await offers.publicPricing(code, [bump.id])).pixAmount).toBe(90);

    const paid = await checkout.charge(code, {
      paymentMethod: 'pix',
      bumpCodes: [bump.id],
      ...buyer,
    });
    const tx = await db!.transaction.findUniqueOrThrow({
      where: { id: paid.transactionId },
    });
    expect(tx).toMatchObject({
      cartId: created.data.id,
      offerId: null,
      userId: ownerId,
    });
    expect(Number(tx.amount)).toBe(90);
    await settle(tx.id, 'COMPLETED');

    // Book A (with its bump) is 40 of 90, book B is 50 of 90; nobody pays for the other's people.
    const total = await net(tx.id);
    const netB = Math.floor((total * 5000) / 9000);
    const netA = total - netB;
    const cut = (value: number, bps: number) =>
      Math.floor((value * bps) / 10000);
    expect(await balance(affA.person.id)).toBe(cut(netA, 3000));
    expect(await balance(affB.person.id)).toBe(cut(netB, 1000));
    expect(await balance(partner.id)).toBe(cut(netB, 2000));
    expect(await balance(ana.id)).toBe(netA - cut(netA, 3000));
    expect(await balance(bia.id)).toBe(
      netB - cut(netB, 1000) - cut(netB, 2000),
    );
    expect(await balance(ownerId)).toBe(0);

    // Each seller's statement shows only the own part.
    const statement = await new PlatformFinanceService(
      db as never,
    ).transactions({ ...req.platformContext, ownerUserId: ana.id });
    expect(statement.data).toHaveLength(1);
    expect(statement.data[0]).toMatchObject({
      amountCents: 4000,
      netAmountCents: netA - cut(netA, 3000),
      platformFeeCents: 4000 - netA,
    });

    // The integrator learns every product and every commission.
    await new PlatformSalesEventsService(db as never).capture();
    const { events } = await new PlatformSalesEventsService(
      db as never,
    ).history(req.platformContext, '');
    const event = (events as any[]).find(
      (e) => e.orderId === tx.id && e.event === 'purchase_approved',
    );
    expect(event.cartId).toBe(created.data.id);
    expect(event.items.map((i: any) => [i.offerId, i.productId])).toEqual([
      [a.offer.id, a.product.id],
      [b.offer.id, b.product.id],
      [a.offer.id, bump.id],
    ]);
    expect(event.affiliates).toMatchObject([
      {
        offerId: a.offer.id,
        code: affA.code,
        commissionCents: cut(netA, 3000),
        merchantId: 'afiliado-a',
      },
      {
        offerId: b.offer.id,
        code: affB.code,
        commissionCents: cut(netB, 1000),
      },
    ]);
    // Who is not a merchant of the platform is never identified.
    expect(event.affiliates[1]).not.toHaveProperty('merchantId');

    // The buyer gets one e-mail with everything, once.
    const mails: any[] = [];
    const delivery = new OfferFulfillmentService(
      db as never,
      new PrismaFulfillmentMarkers(db as never),
      { sendEbookAccessEmail: async (m: any) => mails.push(m) } as never,
    );
    const settled = { transactionId: tx.id, kind: 'PAID' as const };
    expect(await delivery.deliver(settled)).toBe('done');
    expect(await delivery.deliver(settled)).toBe('done');
    expect(mails).toHaveLength(1);
    for (const name of ['Livro A', 'Livro B', 'Bump A'])
      expect(mails[0].body).toContain(`Acesso de ${name}`);

    // The upsell is a sale of the item's own seller and keeps the affiliate of that item.
    const upsell = await checkout.charge(b.offer.code, {
      paymentMethod: 'pix',
      parentChargeId: paid.chargeId,
      funnelProductId: up.id,
      ...buyer,
    });
    const upTx = await db!.transaction.findUniqueOrThrow({
      where: { id: upsell.transactionId },
    });
    expect(upTx).toMatchObject({ userId: bia.id, offerId: b.offer.id });
    expect((upTx.financialSnapshot as any).coproduction.affiliate.code).toBe(
      affB.code,
    );

    await expect(
      checkout.charge(code, { paymentMethod: 'pix', ...buyer }),
    ).rejects.toThrow('já foi pago');
    await expect(
      carts.replace(req, created.data.id, {
        items: [{ offerId: a.offer.id }],
      }),
    ).rejects.toThrow('já foi pago');

    // Half back, then the rest: everybody ends at zero.
    const people = [ana, bia, partner, affA.person, affB.person];
    const before = await Promise.all(people.map((p) => balance(p.id)));
    await db!.$transaction(async (p) =>
      applyPartialRefund(
        p,
        await p.transaction.findUniqueOrThrow({ where: { id: tx.id } }),
        { totalRefunded: 45, source: 'DOM_WEBHOOK' },
      ),
    );
    for (const [i, p] of people.entries())
      expect(
        Math.abs((await balance(p.id)) - before[i] / 2),
      ).toBeLessThanOrEqual(1);
    await settle(tx.id, 'REFUNDED');
    for (const p of people) expect(await balance(p.id)).toBe(0);
  },
);

run('a person who sells one book and promotes another gets both', async () => {
  const [ana, bia] = await Promise.all([user(), user()]);
  const a = await book(ana.id, 'A', 5000);
  const b = await book(bia.id, 'B', 5000);
  const service = new AffiliateService(
    db as never,
    new CoproductionService(db as never),
  );
  await service.setOfferDefault(bia.id, b.offer.id, 5000);
  const { code } = await service.joinOffer(bia.id, b.offer.id, ana.id);
  const cart = await carts.create(req, {
    items: [{ offerId: a.offer.id }, { offerId: b.offer.id }],
  });
  // The code in the address applies only where the person is an affiliate.
  const paid = await checkout.charge(cart.data.code, {
    paymentMethod: 'pix',
    tracking: { aff: code },
    ...buyer,
  });
  await settle(paid.transactionId, 'COMPLETED');
  const total = await net(paid.transactionId);
  const netB = Math.floor(total / 2);
  expect(await balance(ana.id)).toBe(total - netB + Math.floor(netB / 2));
  expect(await balance(bia.id)).toBe(netB - Math.floor(netB / 2));
});

run('margin shares follow the value of each book', async () => {
  const [ana, bia, partner] = await Promise.all([user(), user(), user()]);
  const a = await book(ana.id, 'A', 3000);
  const b = await book(bia.id, 'B', 6000);
  const admin = await db!.user.create({
    data: {
      name: 'Admin',
      email: `${crypto.randomUUID()}@test.dev`,
      password: 'x',
      role: 'ADMIN',
    },
  });
  await new MarginAffiliateService(
    db as never,
    new CoproductionService(db as never),
  ).save(admin.id, 'ofertas', b.offer.id, {
    version: 0,
    defaultPercentageBps: null,
    commissionOnRenewals: null,
    affiliates: [],
    coproducers: [{ email: partner.email, percentageBps: 5000 }],
  });
  const cart = await carts.create(req, {
    items: [{ offerId: a.offer.id }, { offerId: b.offer.id }],
  });
  const paid = await checkout.charge(cart.data.code, {
    paymentMethod: 'pix',
    ...buyer,
  });
  const tx = await db!.transaction.update({
    where: { id: paid.transactionId },
    data: { netAmount: 80 },
  });
  await db!.transaction.update({
    where: { id: tx.id },
    data: {
      financialSnapshot: {
        ...(tx.financialSnapshot as object),
        buyerTotalCents: 9000,
        acquirerCost: { realizedCents: 100 },
        cashbackCents: 0,
      },
    },
  });
  await settle(tx.id, 'COMPLETED');
  // Margin 9,00: 6,00 belong to book B, half of it to the partner.
  expect(await balance(partner.id)).toBe(300);
});

run('carts refuse what cannot be sold together', async () => {
  const ana = await user();
  const pix = await book(ana.id, 'PIX', 3000, { acceptedMethods: ['PIX'] });
  const cardOnly = await book(ana.id, 'Cartão', 3000, {
    acceptedMethods: ['CREDIT_CARD'],
  });
  const foreign = await book(ana.id, 'Fora', 3000, { platformTag: null });
  const create = (...ids: string[]) =>
    carts.create(req, { items: ids.map((offerId) => ({ offerId })) });
  await expect(create(pix.offer.id, cardOnly.offer.id)).rejects.toThrow(
    'meio de pagamento em comum',
  );
  await expect(create(foreign.offer.id)).rejects.toThrow('não encontrada');

  const cart = await create(pix.offer.id);
  // One seller only: the sale is the seller's own.
  const paid = await checkout.charge(cart.data.code, {
    paymentMethod: 'pix',
    ...buyer,
  });
  expect(
    (
      await db!.transaction.findUniqueOrThrow({
        where: { id: paid.transactionId },
      })
    ).userId,
  ).toBe(ana.id);
  await db!.offer.update({
    where: { id: pix.offer.id },
    data: { isActive: false },
  });
  await expect(offers.getPublicByCode(cart.data.code)).rejects.toThrow(
    'não está mais disponível',
  );
  await expect(
    carts.get(
      { platformContext: { ...req.platformContext, tag: 'X' } },
      cart.data.id,
    ),
  ).rejects.toThrow('Carrinho não encontrado');
});
