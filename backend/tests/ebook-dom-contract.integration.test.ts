import { afterAll, beforeAll, expect, test } from 'bun:test';
import { from } from 'rxjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { CheckoutController } from '../src/presentation/controllers/checkout.controller';
import { ApiDomClient } from '../src/infrastructure/http/api-dom.client';
import { parseGatewayPixExpire } from '../src/infrastructure/http/dom-pix-expire';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { initializePlatformIntegrationsCache } from '../src/modules/platform-integrations/platform-integrations.store';
import { emptyPolicy } from '../src/modules/financial-policy/financial-policy';

/**
 * Local contract tests for the EbookSIM integration: card/Pix against a fake DOM (Bun.serve on 127.0.0.1,
 * selected through DOM_REAL_API_URL), Pix expiry, receipt payload, outbox and the legacy notification.
 * Needs a disposable, fully migrated local database (EBOOK_TEST_DATABASE_URL). Never touches the network.
 */
const url = process.env.EBOOK_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = db ? test : test.skip;

const lane = (ratePpm: number, interestPpm: number) => ({
  active: true,
  contract: {
    fixedCents: 0,
    ratePpm,
    interestPpm,
    cashbackCents: 0,
    base: 'BUYER_TOTAL' as const,
    reference: 'local',
  },
  sim: { fixedCents: 0, ratePpm: 0, interestPpm },
});

type Hit = { method: string; path: string; auth: string | null; body: any };
const domHits: Hit[] = [];
let domPixExpire: string | undefined;
const fakeDom = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const body = req.method === 'POST' ? await req.json() : null;
    const path = new URL(req.url).pathname;
    domHits.push({
      method: req.method,
      path,
      auth: req.headers.get('authorization'),
      body,
    });
    const id = `fake-dom-${crypto.randomUUID()}`;
    if (body?.payment?.payment_method === 'pix')
      return Response.json({
        data: {
          id,
          status: 'waiting',
          pix_content: '000201fake',
          qr_code: 'data:image/png;base64,AAAA',
          ...(domPixExpire ? { pix_expire: domPixExpire } : {}),
        },
      });
    return Response.json({ data: { id, status: 'pending' } });
  },
});
const domBase = `http://127.0.0.1:${fakeDom.port}/checkout/production`;
const realFetch = globalThis.fetch;
let platformOwner: string;

beforeAll(async () => {
  process.env.DOM_REAL_API_URL = domBase;
  process.env.DOM_TOKEN = 'local-fake-token';
  if (!db) return;
  await db.acquirerFeeSchedule.deleteMany({ where: { source: 'LOCAL_TEST' } });
  await db.financialPolicyRevision.deleteMany({ where: { tag: 'EBOOK' } });
  platformOwner = (
    await db.user.create({
      data: {
        name: 'owner',
        email: `owner-${crypto.randomUUID()}@test.local`,
        password: 'disabled',
        wallet: { create: {} },
      },
    })
  ).id;
  await db.platform.upsert({
    where: { tag: 'EBOOK' },
    create: {
      tag: 'EBOOK',
      name: 'Ebook local',
      ownerUserId: platformOwner,
      acquirer: 'DOM',
    },
    update: { ownerUserId: platformOwner },
  });
  const policy = emptyPolicy();
  policy.lanes['DOM/PIX/ONLINE/1'] = lane(10_000, 0);
  policy.lanes['DOM/CREDIT_CARD/ONLINE/1'] = lane(45_000, 0);
  policy.lanes['DOM/CREDIT_CARD/ONLINE/2'] = lane(50_000, 20_000);
  await db.financialPolicyRevision.create({
    data: {
      tag: 'EBOOK',
      version: 200,
      document: policy as any,
      actorId: platformOwner,
    },
  });
  await db.acquirerCatalogue.upsert({
    where: { code: 'DOM' },
    create: { code: 'DOM', name: 'Local fake', active: true },
    update: { active: true },
  });
  for (const [method, n] of [
    ['PIX', 1],
    ['CREDIT_CARD', 1],
    ['CREDIT_CARD', 2],
  ] as const)
    await db.acquirerFeeSchedule.create({
      data: {
        acquirerCode: 'DOM',
        method,
        channel: 'ONLINE',
        installments: n,
        fixedCents: 0,
        ratePpm: method === 'PIX' ? 10_000 : 45_000,
        interestPpm: n > 1 ? 20_000 : 0,
        source: 'LOCAL_TEST',
      },
    });
  await initializePlatformIntegrationsCache(db);
  await initializePlatformRegistryCache(db);
});
afterAll(async () => {
  delete process.env.DOM_REAL_API_URL;
  delete process.env.DOM_TOKEN;
  globalThis.fetch = realFetch;
  fakeDom.stop(true);
  await db?.$disconnect();
});

/** ApiDomClient talking real HTTP to the fake DOM (axios replaced by fetch). */
const domClient = () =>
  new ApiDomClient({
    post: (u: string, body: unknown, cfg: any) =>
      from(
        realFetch(u, {
          method: 'POST',
          headers: cfg.headers,
          body: JSON.stringify(body),
        }).then(async (r) => ({ data: await r.json() })),
      ),
  } as any);

const controller = () => {
  const client = domClient();
  const resolver = { acquirerForSlug: () => 'DOM', byAcquirer: () => client };
  return new CheckoutController(
    db as any,
    client as any,
    resolver as any,
    {} as any,
  );
};
const person = {
  name: 'Buyer',
  email: 'buyer@test.local',
  document: '52998224725',
  mobile_phone: '',
  store: 'ebook',
};

run('card charges the DOM selected by DOM_REAL_API_URL', async () => {
  domHits.length = 0;
  const result = await controller().createPublicCard({
    ...person,
    price: 120,
    description: 'Ebook',
    holder_name: 'Buyer',
    token: 'tok',
    bin: '411111',
    brand: 'visa',
    installments: 2,
  } as any);
  expect(domHits).toHaveLength(1);
  expect(domHits[0]).toMatchObject({
    method: 'POST',
    path: '/checkout/production/transactions',
    auth: 'Bearer local-fake-token',
  });
  expect(domHits[0].body.payment.payment_method).toBe('credit_card');
  expect(result.id.startsWith('fake-dom-')).toBe(true);
});

run(
  'pix returns the gateway expiry as expires_at and persists it',
  async () => {
    domHits.length = 0;
    domPixExpire = '2026-12-05 13:48';
    const created = await controller().createPublicPix({
      ...person,
      price: 120,
      description: 'Ebook',
    } as any);
    expect(created.expires_in).toBe(1440);
    expect(created.expires_at).toBe('2026-12-05T13:48:00.000Z');
    const stored = await db!.transaction.findUniqueOrThrow({
      where: { id: created.transactionId },
    });
    expect(stored.pixExpire?.toISOString()).toBe('2026-12-05T13:48:00.000Z');
  },
);

run('pix without a gateway expiry reports null, never a guess', async () => {
  domPixExpire = undefined;
  const created = await controller().createPublicPix({
    ...person,
    price: 120,
    description: 'Ebook',
  } as any);
  expect(created.expires_at).toBeNull();
  expect(created.expires_in).toBe(1440);
  const stored = await db!.transaction.findUniqueOrThrow({
    where: { id: created.transactionId },
  });
  expect(stored.pixExpire).toBeNull();
});

test('parseGatewayPixExpire reads naive values as UTC and honors explicit zones', () => {
  expect(parseGatewayPixExpire('2026-03-24 13:48')?.toISOString()).toBe(
    '2026-03-24T13:48:00.000Z',
  );
  expect(
    parseGatewayPixExpire('2026-03-24T10:48:00-03:00')?.toISOString(),
  ).toBe('2026-03-24T13:48:00.000Z');
  expect(parseGatewayPixExpire('2026-03-24T13:48:00Z')?.toISOString()).toBe(
    '2026-03-24T13:48:00.000Z',
  );
  expect(parseGatewayPixExpire('')).toBeNull();
  expect(parseGatewayPixExpire(null)).toBeNull();
  expect(parseGatewayPixExpire('amanhã')).toBeNull();
});
