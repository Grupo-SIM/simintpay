import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { PrismaUserRepository } from '../src/infrastructure/database/repositories/prisma-user.repository';
import { OfferService } from '../src/modules/offer/offer.service';
import { OfferAccessEventsService } from '../src/modules/offer-access/offer-access-events.service';
import { OfferAccessCompatService } from '../src/modules/offer-access/offer-access.compat.service';
import { OfferAccessService } from '../src/modules/offer-access/offer-access.service';
import { PagatgNotifier } from '../src/modules/offer-access/pagatg-notifier';

/**
 * Contract the api-pagatg consumes from `/payments/pix-plan*` and `/payments/plan-access`
 * (`apiDom.service.ts`): response shapes, ownership rules and the PX- link codes, served by the
 * offer adapter that is always on. Disposable local Postgres only.
 */
const url = process.env.OFFER_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = db
  ? (name: string, fn: () => Promise<void>) => test(name, fn, 60_000)
  : test.skip;

const uid = () => crypto.randomUUID().slice(0, 8);
let seller: { id: string; role: string };
let other: { id: string; role: string };
let admin: { id: string; role: string };
let compat: OfferAccessCompatService;
let access: OfferAccessService;

async function user(role: 'USER' | 'ADMIN') {
  const created = await db!.user.create({
    data: {
      name: role,
      email: `${role.toLowerCase()}-${uid()}@test.dev`,
      password: 'x',
      role,
      clientStatus: role === 'ADMIN' ? null : 'APPROVED',
    },
  });
  return { id: created.id, role: created.role as string };
}

beforeAll(async () => {
  if (!db) return;
  const notifier = new PagatgNotifier();
  (notifier as any).notify = async () => true;
  access = new OfferAccessService(
    db as never,
    notifier,
    new OfferAccessEventsService(),
  );
  compat = new OfferAccessCompatService(
    db as never,
    new OfferService(db as never, new PrismaUserRepository(db as never)),
    {} as never,
    {} as never,
    access,
  );
  seller = await user('USER');
  other = await user('USER');
  admin = await user('ADMIN');
});
afterAll(async () => {
  await db?.$disconnect();
});

const create = (over: Record<string, unknown> = {}) =>
  compat.createPlan(seller.id, seller.role, {
    price: 49.9,
    description: 'Plano Pix Mensal',
    frequency_type: 'MONTH',
    redirectUrl: 'https://pagatg.example/ok',
    webhookUrl: 'https://pagatg.example/webhook/signature',
    ...over,
  });

run('createPlan returns the legacy plan row plus a PX- link code', async () => {
  const plan = await create({ frequency_type: 'QUARTER', price: 120 });
  expect(plan).toMatchObject({
    userId: seller.id,
    type: 'TRIMESTRAL',
    price: 120,
    description: 'Plano Pix Mensal',
    redirectUrl: 'https://pagatg.example/ok',
    webhookUrl: 'https://pagatg.example/webhook/signature',
    status: 'ACTIVE',
  });
  expect(plan.linkCode).toMatch(/^PX-[A-Z0-9]+$/);
  const offer = await db!.offer.findUniqueOrThrow({ where: { id: plan.id } });
  expect(offer.renewalMode).toBe('MANUAL_PAY');
  expect(offer.intervalCount).toBe(3);
  expect(offer.acceptedMethods).toEqual(['PIX']);
});

run('link-code lookups keep the shape the PAGATG checkout reads', async () => {
  const plan = await create();
  const lc = await compat.getLinkCode(plan.linkCode);
  expect(lc).toMatchObject({
    code: plan.linkCode,
    pixCreditPlanId: plan.id,
    isActive: true,
  });
  const details = await compat.getLinkCodeDetails(plan.linkCode);
  expect(details.pixCreditPlanId).toBe(plan.id);
  expect(details.token).toBeNull();
  expect(details.plan).toMatchObject({
    id: plan.id,
    value: 49.9,
    frequencyType: 'MONTH',
    paymentMethods: ['pix'],
    userId: seller.id,
    status: 'ACTIVE',
    frequency: 1,
    retryDays: 0,
    domPlanId: null,
    externalReference: null,
  });
  await expect(compat.getLinkCodeDetails('PX-NOPE0000')).rejects.toThrow(
    'não encontrado',
  );
  const second = await compat.createLinkCode(seller.id, plan.id);
  expect(second.code).not.toBe(plan.linkCode);
  expect(second.pixCreditPlanId).toBe(plan.id);
});

run('list and detail shapes, ownership and pagination meta', async () => {
  const mine = await create({ description: `Lista ${uid()}` });
  const page = await compat.listPlans({
    userId: seller.id,
    page: 1,
    limit: 100,
  });
  const row = page.items.find((i) => i.id === mine.id)!;
  expect(row).toMatchObject({
    type: 'MONTHLY',
    price: 49.9,
    status: 'ACTIVE',
    linkCode: mine.linkCode,
    subscriberCount: 0,
  });
  expect(page.meta).toMatchObject({ currentPage: 1, itemsPerPage: 100 });
  const others = await compat.listPlans({
    userId: other.id,
    page: 1,
    limit: 10,
  });
  expect(others.items.find((i) => i.id === mine.id)).toBeUndefined();
  const adminView = await compat.listPlans({
    userId: admin.id,
    role: 'ADMIN',
    page: 1,
    limit: 100,
  });
  expect(adminView.items.find((i) => i.id === mine.id)).toBeTruthy();

  const detail = await compat.getPlan(seller.id, mine.id);
  expect(detail.data).toMatchObject({
    id: mine.id,
    price: 49.9,
    frequency_type: 'MONTHLY',
    status: 'ACTIVE',
    linkCode: mine.linkCode,
  });
  await expect(compat.getPlan(other.id, mine.id)).rejects.toThrow(
    'não pertence',
  );
  expect((await compat.getPlan(admin.id, mine.id, 'ADMIN')).data.id).toBe(
    mine.id,
  );
});

run('update, toggle and delete keep the legacy semantics', async () => {
  const plan = await create();
  const updated = await compat.updatePlan(seller.id, plan.id, {
    price: 59.9,
    frequency_type: 'YEAR',
  });
  expect(updated.data.id).toBe(plan.id);
  const after = await compat.getPlan(seller.id, plan.id);
  expect(after.data).toMatchObject({ price: 59.9, frequency_type: 'ANUAL' });
  await expect(
    compat.updatePlan(seller.id, plan.id, { price: 0 }),
  ).rejects.toThrow('maior que zero');

  const toggled = await compat.togglePlanStatus(seller.id, plan.id);
  expect(toggled).toMatchObject({
    success: true,
    newStatus: 'INACTIVE',
    affectedAccesses: 0,
  });
  await expect(compat.createLinkCode(seller.id, plan.id)).rejects.toThrow(
    'inativo',
  );

  const del = await compat.deletePlan(seller.id, plan.id);
  expect(del).toEqual({
    success: true,
    message: 'Plano PIX deletado com sucesso',
  });
  expect(await db!.offer.findUnique({ where: { id: plan.id } })).toBeNull();
});

run('a plan with access history is hidden, not deleted', async () => {
  const plan = await create();
  const document = String(
    10000000000 + Math.floor(Math.random() * 89999999999),
  );
  await db!.offerAccess.create({
    data: {
      offerId: plan.id,
      ownerUserId: seller.id,
      customerDocument: document,
      customerEmail: `c-${uid()}@test.dev`,
      isActive: true,
      expiresAt: new Date(Date.now() + 10 * 86400000),
      totalDaysCredited: 30,
    } as never,
  });
  await compat.deletePlan(seller.id, plan.id);
  const offer = await db!.offer.findUniqueOrThrow({ where: { id: plan.id } });
  expect(offer.isActive).toBe(false);
  await expect(compat.getPlan(seller.id, plan.id)).rejects.toThrow(
    'não encontrado',
  );
  await expect(compat.getLinkCode(plan.linkCode)).rejects.toThrow();
});

run(
  'plan-access and admin listing expose the fields PAGATG reads',
  async () => {
    const plan = await create();
    const document = String(
      10000000000 + Math.floor(Math.random() * 89999999999),
    );
    const expiresAt = new Date(Date.now() + 10 * 86400000);
    await db!.offerAccess.create({
      data: {
        offerId: plan.id,
        ownerUserId: seller.id,
        customerDocument: document,
        customerEmail: `c-${uid()}@test.dev`,
        isActive: true,
        expiresAt,
        totalDaysCredited: 30,
      } as never,
    });
    const pa = await access.getPlanAccess(seller.id, document);
    expect(Object.keys(pa).sort()).toEqual([
      'expiresAt',
      'isActive',
      'remainingDays',
      'totalDaysCredited',
    ]);
    expect(pa).toMatchObject({ isActive: true, totalDaysCredited: 30 });
    expect(pa.remainingDays).toBeGreaterThanOrEqual(9);
    expect(await access.getPlanAccess(seller.id, '00000000000')).toEqual({
      isActive: false,
      expiresAt: null,
      remainingDays: 0,
      totalDaysCredited: 0,
    });
    const list = await compat.listAccess({
      page: 1,
      limit: 20,
      userId: seller.id,
      pixPlanId: plan.id,
    });
    expect(list.meta).toMatchObject({
      currentPage: 1,
      itemsPerPage: 20,
      totalItems: 1,
      totalPages: 1,
    });
    expect(list.planAccess[0]).toMatchObject({
      userId: seller.id,
      customerDocument: document,
      isActive: true,
      totalDaysCredited: 30,
      pixPlanCode: plan.linkCode,
    });
  },
);

run(
  'decrement-all expires lapsed credit and keeps the response shape',
  async () => {
    const plan = await create();
    const document = String(
      10000000000 + Math.floor(Math.random() * 89999999999),
    );
    const lapsed = await db!.offerAccess.create({
      data: {
        offerId: plan.id,
        ownerUserId: seller.id,
        customerDocument: document,
        customerEmail: `c-${uid()}@test.dev`,
        isActive: true,
        expiresAt: new Date(Date.now() - 86400000),
        totalDaysCredited: 30,
      } as never,
    });
    const res = await access.decrementAll();
    expect(res).toMatchObject({ errors: 0 });
    expect(res.expired).toBeGreaterThanOrEqual(1);
    expect(res.details.find((d) => d.id === lapsed.id)).toMatchObject({
      isActive: false,
      afterDays: 0,
    });
    expect(
      (await db!.offerAccess.findUniqueOrThrow({ where: { id: lapsed.id } }))
        .isActive,
    ).toBe(false);
  },
);
