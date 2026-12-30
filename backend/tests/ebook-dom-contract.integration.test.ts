import { afterAll, beforeAll, expect, test } from 'bun:test';
import { from } from 'rxjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { CheckoutController } from '../src/presentation/controllers/checkout.controller';
import { ApiDomClient } from '../src/infrastructure/http/api-dom.client';
import { parseGatewayPixExpire } from '../src/infrastructure/http/dom-pix-expire';
import { ProcessDomWebhookUseCase } from '../src/application/use-cases/webhook/process-dom-webhook.use-case';
import {
  ebookHash,
  validateEbookManifest,
} from '../src/modules/platform-core/ebook-manifest';
import { buildEbookFunding } from '../src/modules/platform-core/ebook-settlement';
import { parseDomEventTimestamp } from '../src/infrastructure/http/dom-event-time';
import { EbookReceiptOutboxService } from '../src/modules/platform-core/ebook-receipt-outbox.service';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { initializePlatformIntegrationsCache } from '../src/modules/platform-integrations/platform-integrations.store';
import { initializePlatformTaxasCache } from '../src/modules/platform-taxas/platform-taxas.store';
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
  await initializePlatformTaxasCache(db);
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
  // Cashback is off for the EBOOK platform, so the charge must declare it per transaction.
  expect(domHits[0].body.payment.cashback_disabled).toBe(true);
  expect(result.id.startsWith('fake-dom-')).toBe(true);
});

run('public card and pix honor the platform cashback scope', async () => {
  const setCashback = async (active: boolean) => {
    await db!.platformTaxaOverride.upsert({
      where: {
        tag_key: { tag: 'EBOOK', key: 'CASHBACK_DOM_ATIVO' },
      },
      create: {
        tag: 'EBOOK',
        key: 'CASHBACK_DOM_ATIVO',
        value: active ? 1 : 0,
      },
      update: { value: active ? 1 : 0 },
    });
    await initializePlatformTaxasCache(db);
  };
  try {
    await setCashback(true);
    domHits.length = 0;
    await controller().createPublicCard({
      ...person,
      price: 120,
      description: 'Ebook',
      holder_name: 'Buyer',
      token: 'tok',
      bin: '411111',
      brand: 'visa',
      installments: 1,
    } as any);
    expect(domHits[0].body.payment.cashback_disabled).toBeUndefined();
    await controller().createPublicPix({
      ...person,
      price: 120,
      description: 'Ebook',
    } as any);
    expect(domHits[1].body.payment.cashback_disabled).toBeUndefined();

    await setCashback(false);
    domHits.length = 0;
    await controller().createPublicCard({
      ...person,
      price: 120,
      description: 'Ebook',
      holder_name: 'Buyer',
      token: 'tok',
      bin: '411111',
      brand: 'visa',
      installments: 1,
    } as any);
    expect(domHits[0].body.payment.cashback_disabled).toBe(true);
    await controller().createPublicPix({
      ...person,
      price: 120,
      description: 'Ebook',
    } as any);
    expect(domHits[1].body.payment.cashback_disabled).toBe(true);
  } finally {
    await db!.platformTaxaOverride.deleteMany({
      where: { tag: 'EBOOK', key: 'CASHBACK_DOM_ATIVO' },
    });
    await initializePlatformTaxasCache(db);
  }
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

/** An EBOOK_V1 order ready to be paid: transaction + settlement bound to `paymentId`, as the checkout leaves it. */
async function v1Order(opts: {
  method: 'PIX' | 'CREDIT_CARD';
  installments: number;
  amount: number;
}) {
  const users = await Promise.all(
    ['owner', 'affiliate'].map((name) =>
      db!.user.create({
        data: {
          name,
          email: `${name}-${crypto.randomUUID()}@test.local`,
          password: 'disabled',
          wallet: { create: {} },
        },
      }),
    ),
  );
  const [owner, affiliate] = users.map((u) => u.id);
  const manifestId = crypto.randomUUID();
  const orderNumber = `ORD-2026-${manifestId.slice(0, 6)}`;
  const manifest = validateEbookManifest({
    version: 1,
    manifestId,
    orderId: 7,
    orderNumber,
    currency: 'BRL',
    grossCents: 10000,
    fixedFeeSnapshot: { version: 1 },
    items: [
      {
        itemId: 'item-1',
        productId: 1,
        quantity: 1,
        grossCents: 10000,
        fixedFeeCents: 0,
        owner: { externalUserId: 'owner', document: '52998224725' },
        affiliate: {
          externalUserId: 'affiliate',
          document: '11144477735',
          linkId: 1,
          linkCode: 'TEST',
          commissionRateBps: 2000,
        },
        buyer: { externalUserId: 'buyer', document: null },
      },
    ],
  });
  const transaction = await db!.transaction.create({
    data: {
      userId: owner,
      amount: opts.amount,
      netAmount: 90,
      status: 'PENDING',
      settlementBasis: 'EBOOK_V1',
      platformTag: 'EBOOK',
      paymentMethod: opts.method,
      installments: opts.installments,
      customerEmail: 'buyer@test.local',
    },
  });
  const funding = buildEbookFunding(manifest, 1000, { owner, affiliate }, [], {
    fixedFeeCents: 1000,
  });
  const paymentId = `pay-${crypto.randomUUID()}`;
  const settlementId = `enrollment-${crypto.randomUUID()}`;
  await db!
    .$executeRaw`INSERT INTO "EbookSettlement" (id,"manifestId","orderNumber","manifestHash",manifest,identities,"capabilityHash",funding,state,"providerPaymentId","transactionId") VALUES (${settlementId},${manifestId},${orderNumber},${ebookHash(manifest)},${JSON.stringify(manifest)}::jsonb,'{}'::jsonb,'test',${JSON.stringify(funding)}::jsonb,'PENDING',${paymentId},${transaction.id})`;
  return { transaction, paymentId, settlementId, orderNumber };
}
const webhookUseCase = () =>
  new ProcessDomWebhookUseCase(
    db as any,
    {} as any,
    { onTransactionStatusChanged: async () => {} } as any,
  );
const domEvent = (
  order: { paymentId: string; transaction: { id: string } },
  over: Record<string, unknown> = {},
) => ({
  event: 'transaction',
  signature: `sig-${crypto.randomUUID()}`,
  data: {
    id: order.paymentId,
    status: 'paid',
    amount: 12_000,
    cod_external: order.transaction.id,
    payment_method: 'credit_card',
    installments: 2,
    created_at: '2026-12-03 09:59:00',
    updated_at: '2026-12-03 10:00:05',
    ...over,
  },
});

test('parseDomEventTimestamp reads naive DOM timestamps as UTC-03:00', () => {
  expect(parseDomEventTimestamp('2026-12-03 10:00:05')?.toISOString()).toBe(
    '2026-12-03T13:00:05.000Z',
  );
  expect(parseDomEventTimestamp('2026-12-03T10:00:05Z')?.toISOString()).toBe(
    '2026-12-03T10:00:05.000Z',
  );
  expect(parseDomEventTimestamp(undefined)).toBeNull();
});

run(
  'approval records paidAt from the DOM event, status history and the enriched receipt',
  async () => {
    const order = await v1Order({
      method: 'CREDIT_CARD',
      installments: 2,
      amount: 120,
    });
    const event = domEvent(order);
    await webhookUseCase().execute(event);
    await webhookUseCase().execute(domEvent(order)); // redelivery: no second receipt, paidAt unchanged
    const transaction = await db!.transaction.findUniqueOrThrow({
      where: { id: order.transaction.id },
    });
    expect(transaction.status).toBe('COMPLETED');
    expect(transaction.paidAt?.toISOString()).toBe('2026-12-03T13:00:05.000Z');
    const history = await db!.transactionStatusHistory.findMany({
      where: { transactionId: transaction.id },
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      fromStatus: 'PENDING',
      toStatus: 'COMPLETED',
    });
    expect(history[0].metadata).toMatchObject({
      source: 'DOM_WEBHOOK',
      eventId: event.signature,
      providerEventAt: '2026-12-03T13:00:05.000Z',
      paidAt: '2026-12-03T13:00:05.000Z',
      paidAtSource: 'PROVIDER_EVENT',
    });
    const receipts = await db!.$queryRaw<
      { id: string; payload: any }[]
    >`SELECT id,payload FROM "EbookSettlementReceipt" WHERE "settlementId" = ${order.settlementId}`;
    expect(receipts).toHaveLength(1);
    expect(receipts[0].payload).toMatchObject({
      version: 1,
      receiptId: `${order.settlementId}:1`,
      status: 'SETTLED',
      grossCents: 10000,
      paymentId: order.paymentId,
      currency: 'BRL',
      paymentMethod: 'CREDIT_CARD',
      installments: 2,
      amountCents: 12000,
      paidAt: '2026-12-03T13:00:05.000Z',
    });
    expect(receipts[0].payload.refundedAmountCents).toBeUndefined();
  },
);

run(
  'without a DOM timestamp paidAt falls back to the receipt time',
  async () => {
    const order = await v1Order({
      method: 'PIX',
      installments: 1,
      amount: 100,
    });
    const before = Date.now();
    await webhookUseCase().execute(
      domEvent(order, { created_at: undefined, updated_at: undefined }),
    );
    const transaction = await db!.transaction.findUniqueOrThrow({
      where: { id: order.transaction.id },
    });
    expect(transaction.paidAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const history = await db!.transactionStatusHistory.findFirstOrThrow({
      where: { transactionId: transaction.id },
    });
    expect((history.metadata as any).paidAtSource).toBe('RECEIVED_AT');
  },
);

run(
  'a refund after approval keeps paidAt and reports the refunded amount',
  async () => {
    const order = await v1Order({
      method: 'CREDIT_CARD',
      installments: 2,
      amount: 120,
    });
    await webhookUseCase().execute(domEvent(order));
    await webhookUseCase().execute(
      domEvent(order, {
        status: 'refunded',
        updated_at: '2026-12-04 08:00:00',
      }),
    );
    const receipts = await db!.$queryRaw<
      { payload: any }[]
    >`SELECT payload FROM "EbookSettlementReceipt" WHERE "settlementId" = ${order.settlementId} ORDER BY "createdAt"`;
    expect(receipts.map((r) => r.payload.status)).toEqual([
      'SETTLED',
      'REVERSED',
    ]);
    expect(receipts[1].payload).toMatchObject({
      paidAt: '2026-12-03T13:00:05.000Z',
      refundedAmountCents: 12000,
      amountCents: 12000,
    });
  },
);

/** Fake back-ebook: records every call and answers with the status chosen per receiptId/orderNumber. */
const backCalls: { path: string; token: string | null; body: any }[] = [];
const backStatus = new Map<string, number>();
const backEbook = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const body = await req.json();
    const path = new URL(req.url).pathname;
    backCalls.push({ path, token: req.headers.get('x-internal-token'), body });
    const key = body.receiptId ?? body.paymentId ?? body.orderNumber;
    return new Response('{}', { status: backStatus.get(key) ?? 200 });
  },
});
afterAll(() => backEbook.stop(true));

async function configureBackEbook() {
  process.env.PLATFORM_CONFIG_ENCRYPTION_KEY = 'ab'.repeat(32);
  const platform = await db!.platform.findUniqueOrThrow({
    where: { tag: 'EBOOK' },
  });
  await db!.platform.update({
    where: { id: platform.id },
    data: { isActive: true },
  });
  const { encryptPlatformSecret } =
    await import('../src/modules/platform-integrations/platform-secrets');
  for (const [key, data] of [
    ['BACKEND_URL', { url: `http://127.0.0.1:${backEbook.port}` }],
    ['INTERNAL_TOKEN', { encryptedValue: encryptPlatformSecret('fake-token') }],
  ] as const)
    await db!.platformIntegration.upsert({
      where: { platformId_key: { platformId: platform.id, key } },
      create: { platformId: platform.id, key, ...data },
      update: data,
    });
  process.env.INTERNAL_SERVICE_TOKEN = 'fake-internal';
  await initializePlatformIntegrationsCache(db!);
}
const receiptRow = (id: string) =>
  db!.$queryRaw<
    any[]
  >`SELECT id, attempts, "deliveredAt", "failedAt", "lastError", "nextAttemptAt" > now() AS waiting FROM "EbookSettlementReceipt" WHERE id = ${id}`.then(
    (rows) => rows[0],
  );
const makeDue = (id: string) =>
  db!
    .$executeRaw`UPDATE "EbookSettlementReceipt" SET "nextAttemptAt" = now() - interval '1 second' WHERE id = ${id}`;

run(
  'receipt outbox: a failing receipt backs off without blocking the others, then succeeds',
  async () => {
    await configureBackEbook();
    await db!
      .$executeRaw`UPDATE "EbookSettlementReceipt" SET "deliveredAt" = now() WHERE "deliveredAt" IS NULL`;
    const orders = await Promise.all(
      [0, 1, 2].map(() =>
        v1Order({ method: 'PIX', installments: 1, amount: 100 }),
      ),
    );
    const ids = orders.map((o) => `${o.settlementId}:rcpt`);
    for (const [i, o] of orders.entries())
      await db!
        .$executeRaw`INSERT INTO "EbookSettlementReceipt" (id, "settlementId", payload) VALUES (${ids[i]}, ${o.settlementId}, ${JSON.stringify({ receiptId: ids[i] })}::jsonb)`;
    backCalls.length = 0;
    backStatus.set(ids[0], 500); // the oldest receipt fails: it used to block everything behind it
    const outbox = new EbookReceiptOutboxService(db as any);
    await outbox.deliverReceipts();
    expect(backCalls.map((c) => c.body.receiptId).sort()).toEqual(
      [...ids].sort(),
    );
    expect(backCalls.every((c) => c.token === 'fake-token')).toBe(true);
    expect(backCalls[0].path).toBe('/internal/ebook/settlements/receipts');
    const failed = await receiptRow(ids[0]);
    expect(failed).toMatchObject({
      attempts: 1,
      deliveredAt: null,
      failedAt: null,
      lastError: 'HTTP 500',
      waiting: true,
    });
    expect((await receiptRow(ids[1])).deliveredAt).not.toBeNull();
    expect((await receiptRow(ids[2])).deliveredAt).not.toBeNull();
    backCalls.length = 0;
    await outbox.deliverReceipts(); // still backing off: nothing is sent
    expect(backCalls).toHaveLength(0);
    backStatus.delete(ids[0]);
    await makeDue(ids[0]);
    await outbox.deliverReceipts();
    expect(backCalls.map((c) => c.body.receiptId)).toEqual([ids[0]]);
    expect(await receiptRow(ids[0])).toMatchObject({
      attempts: 2,
      lastError: null,
    });
    expect((await receiptRow(ids[0])).deliveredAt).not.toBeNull();
  },
);

run(
  'receipt outbox: gives up visibly after the attempt limit and keeps revisions of a settlement in order',
  async () => {
    process.env.EBOOK_OUTBOX_MAX_ATTEMPTS = '2';
    const order = await v1Order({
      method: 'PIX',
      installments: 1,
      amount: 100,
    });
    const first = `${order.settlementId}:1`;
    const second = `${order.settlementId}:2`;
    for (const id of [first, second])
      await db!
        .$executeRaw`INSERT INTO "EbookSettlementReceipt" (id, "settlementId", payload) VALUES (${id}, ${order.settlementId}, ${JSON.stringify({ receiptId: id })}::jsonb)`;
    await db!
      .$executeRaw`UPDATE "EbookSettlementReceipt" SET "createdAt" = now() - interval '1 minute' WHERE id = ${first}`;
    backCalls.length = 0;
    backStatus.set(first, 503);
    const outbox = new EbookReceiptOutboxService(db as any);
    await outbox.deliverReceipts();
    // revision 2 waits for revision 1 of the same settlement
    expect(backCalls.map((c) => c.body.receiptId)).toEqual([first]);
    await makeDue(first);
    await outbox.deliverReceipts();
    expect(await receiptRow(first)).toMatchObject({
      attempts: 2,
      deliveredAt: null,
      lastError: 'HTTP 503',
    });
    expect((await receiptRow(first)).failedAt).not.toBeNull();
    backStatus.delete(first);
    backCalls.length = 0;
    await outbox.deliverReceipts(); // abandoned receipts are never retried, and stop blocking revision 2
    expect(backCalls.map((c) => c.body.receiptId)).toEqual([second]);
    delete process.env.EBOOK_OUTBOX_MAX_ATTEMPTS;
  },
);

const notice = (paymentId: string) =>
  db!.$queryRaw<
    any[]
  >`SELECT id, payload, attempts, "deliveredAt", "failedAt", "lastError" FROM "EbookPaymentNotification" WHERE id = ${`payment:${paymentId}`}`.then(
    (rows) => rows[0],
  );

run(
  'legacy payment-confirmation notice carries the payment details and is delivered inline when back-ebook answers',
  async () => {
    await configureBackEbook();
    const order = await v1Order({
      method: 'CREDIT_CARD',
      installments: 2,
      amount: 120,
    });
    backCalls.length = 0;
    const event = domEvent(order, {
      description: `Pedido ORD-2026-123456`,
      customer: { email: 'buyer@test.local' },
    });
    await webhookUseCase().execute(event);
    const calls = backCalls.filter(
      (c) => c.path === '/webhook/payment-confirmation',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].token).toBe('fake-internal');
    expect(calls[0].body).toEqual({
      orderNumber: 'ORD-2026-123456',
      status: 'COMPLETED',
      store: 'ebook',
      email: 'buyer@test.local',
      paymentId: order.paymentId,
      transactionId: order.transaction.id,
      amountCents: 12000,
      currency: 'BRL',
      paymentMethod: 'CREDIT_CARD',
      installments: 2,
      paidAt: '2026-12-03T13:00:05.000Z',
      eventId: event.signature,
    });
    expect(await notice(order.paymentId)).toBeUndefined();
  },
);

run(
  'legacy notice that fails (HTTP 500) is queued, retried with backoff and delivered without affecting the webhook',
  async () => {
    await configureBackEbook();
    const order = await v1Order({
      method: 'PIX',
      installments: 1,
      amount: 100,
    });
    backCalls.length = 0;
    backStatus.set(order.paymentId, 500);
    await webhookUseCase().execute(
      domEvent(order, {
        description: `Pedido ORD-2026-654321`,
        payment_method: 'pix',
        installments: 1,
      }),
    ); // resolves: the DOM webhook does not depend on back-ebook
    const transaction = await db!.transaction.findUniqueOrThrow({
      where: { id: order.transaction.id },
    });
    expect(transaction.status).toBe('COMPLETED');
    const queued = await notice(order.paymentId);
    expect(queued).toMatchObject({
      attempts: 1,
      deliveredAt: null,
      failedAt: null,
      lastError: 'HTTP 500',
    });
    expect(queued.payload).toMatchObject({
      orderNumber: 'ORD-2026-654321',
      paymentId: order.paymentId,
      paymentMethod: 'PIX',
      amountCents: 10000,
    });
    const outbox = new EbookReceiptOutboxService(db as any);
    backCalls.length = 0;
    await outbox.deliverNotifications(); // backing off
    expect(backCalls).toHaveLength(0);
    backStatus.delete(order.paymentId);
    await db!
      .$executeRaw`UPDATE "EbookPaymentNotification" SET "nextAttemptAt" = now() - interval '1 second' WHERE id = ${queued.id}`;
    await outbox.deliverNotifications();
    expect(backCalls).toHaveLength(1);
    expect(backCalls[0].path).toBe('/webhook/payment-confirmation');
    expect(backCalls[0].body).toEqual(queued.payload);
    expect(await notice(order.paymentId)).toMatchObject({
      attempts: 2,
      lastError: null,
    });
    expect((await notice(order.paymentId)).deliveredAt).not.toBeNull();
  },
);

run(
  'legacy notice survives a back-ebook that is down (connection error) and a redelivered webhook does not duplicate it',
  async () => {
    await configureBackEbook();
    const order = await v1Order({
      method: 'PIX',
      installments: 1,
      amount: 100,
    });
    const platform = await db!.platform.findUniqueOrThrow({
      where: { tag: 'EBOOK' },
    });
    const wasUrl = `http://127.0.0.1:${backEbook.port}`;
    const down = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => new Response('x'),
    });
    const deadPort = down.port;
    down.stop(true);
    await db!.platformIntegration.update({
      where: {
        platformId_key: { platformId: platform.id, key: 'BACKEND_URL' },
      },
      data: { url: `http://127.0.0.1:${deadPort}` },
    });
    await initializePlatformIntegrationsCache(db!);
    const event = domEvent(order, { description: 'Pedido ORD-2026-777777' });
    await webhookUseCase().execute(event);
    await webhookUseCase().execute({ ...event, signature: 'sig-again' });
    expect(
      await db!.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM "EbookPaymentNotification" WHERE id = ${`payment:${order.paymentId}`}`,
    ).toEqual([{ n: 1 }]);
    expect((await notice(order.paymentId)).lastError).toBeTruthy();
    await db!.platformIntegration.update({
      where: {
        platformId_key: { platformId: platform.id, key: 'BACKEND_URL' },
      },
      data: { url: wasUrl },
    });
    await initializePlatformIntegrationsCache(db!);
  },
);
