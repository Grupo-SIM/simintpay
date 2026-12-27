import { afterEach, expect, spyOn } from 'bun:test';
import { createHash } from 'node:crypto';
import { fixture, run } from '../../affiliate/tests/affiliate-fixture.test';
import { recordCheckoutContext } from '../checkout-context';
import { CheckoutTrackingService } from '../checkout-tracking.service';
import { PixelEventWorker } from '../pixel-event.worker';
import { PlatformSalesEventsService } from '../../platform-core/platform-sales-events.service';
import { metaDeliveries } from '../meta-delivery';
import { PixelService } from '../pixel.service';

process.env.PLATFORM_CONFIG_ENCRYPTION_KEY ??= 'ab'.repeat(32);
process.env.SIMPAY_CHECKOUT_URL = 'https://checkout.local.test';
const TOKEN = 'EAABsbCS1iHgBO0123456789abcdefWXYZ';
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const client = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Test' };
const pixel = (pixelId: string, version = 0) => ({
  version,
  pixelId,
  capiToken: TOKEN,
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
type Sent = {
  url: string;
  access_token: string;
  data: Record<string, any>[];
};
/** Fake Meta: records every call; `reply` picks the answer by pixel. */
function meta(reply: (pixelId: string) => Response | Error = () => ok()) {
  const sent: Sent[] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    const target = String(url);
    sent.push({ url: target, ...JSON.parse(String(init.body)) });
    const answer = reply(target.split('/').at(-2)!);
    if (answer instanceof Error) throw answer;
    return answer;
  }) as never;
  return sent;
}
const ok = () => Response.json({ events_received: 1 });

async function setup(config: Record<string, unknown> = {}) {
  const f = await fixture();
  const pixels = new PixelService(f.prisma as never);
  const tracking = new CheckoutTrackingService(f.prisma as never, pixels);
  const worker = new PixelEventWorker(
    f.prisma as never,
    tracking,
    new PlatformSalesEventsService(f.prisma as never),
  );
  await f.savePlatform({
    defaultPercentageBps: 500,
    affiliates: [{ email: f.aff1.email, percentageBps: null }],
  });
  // Nothing is saved unless the scenario changes it: the defaults are what every platform gets.
  if (Object.keys(config).length)
    await tracking.saveConfig(f.owner.id, f.platform.id, {
      ...(await tracking.getConfig(f.owner.id, f.platform.id)).data,
      ...config,
    });
  /** A sale as the public checkout leaves it, already accepted by the acquirer. */
  const checkout = async (
    opts: {
      aff?: string;
      tracking?: Record<string, string>;
      method?: string;
      status?: string;
    } = {},
  ) => {
    const { row } = await f.sale(opts.aff);
    await f.prisma.transaction.update({
      where: { id: row.id },
      data: {
        offerId: f.offer.id,
        paymentMethod: (opts.method ?? 'PIX') as never,
        status: (opts.status ?? 'PENDING') as never,
        customerEmail: ' Maria@Local.Test ',
        customerPhone: '83999998888',
        customerName: 'Maria Clara Souza',
        customerDocument: '12345678909',
        tracking: {
          src: 'visitor-1',
          fbp: 'fb.1.1.2',
          ...(opts.aff ? { aff: opts.aff } : {}),
        },
      },
    });
    await recordCheckoutContext(f.prisma, {
      transactionId: row.id,
      offerId: f.offer.id,
      tracking: { consent: 'granted', ...opts.tracking },
      client,
    });
    return row.id;
  };
  const events = (transactionId: string) =>
    f.prisma.pixelEventOutbox.findMany({
      where: { transactionId },
      orderBy: { id: 'asc' },
    });
  const pay = (id: string) =>
    f.prisma.transaction.update({
      where: { id },
      data: { status: 'COMPLETED', paidAt: new Date() },
    });
  return { ...f, pixels, tracking, worker, checkout, events, pay };
}

run(
  'tracking: only the most specific level receives (affiliate > offer > platform)',
  async () => {
    const f = await setup();
    const code = await f.codeOf(f.aff1.id);
    const self = { platformId: f.platform.id };
    const seen = async (aff?: string) =>
      (await f.tracking.publicSettings(f.offer.code, aff)).data.pixels.map(
        (p) => p.pixelId,
      );
    expect(await seen(code)).toEqual([]);
    await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
    expect(await seen(code)).toEqual(['11111']);
    await f.pixels.saveOffer(f.owner.id, f.offer.id, pixel('22222'));
    expect(await seen(code)).toEqual(['22222']);
    await f.pixels.saveMine(f.aff1.id, 'affiliate', self, pixel('33333'));
    expect(await seen(code)).toEqual(['33333']);
    expect(await seen()).toEqual(['22222']);
    expect(await seen('inexistente')).toEqual(['22222']);
    // an affiliate sharing the platform's pixel id still wins over the offer
    await f.pixels.saveMine(f.aff1.id, 'affiliate', self, pixel('11111', 1));
    expect(await seen(code)).toEqual(['11111']);
    // the integrator gets the same winner as the checkout
    expect(
      (await f.pixels.applicable(f.platform.id, code, f.offer.id)).pixels.map(
        (p) => [p.level, p.pixelId],
      ),
    ).toEqual([['affiliate', '11111']]);
    expect(
      JSON.stringify(await f.tracking.publicSettings(f.offer.code, code)),
    ).not.toContain('EAAB');
  },
);

run(
  'tracking: payment events go to the sale affiliate, once, hashed and without the token stored',
  async () => {
    const f = await setup();
    await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
    await f.pixels.saveMine(
      f.aff1.id,
      'affiliate',
      { platformId: f.platform.id },
      pixel('33333'),
    );
    const id = await f.checkout({
      aff: await f.codeOf(f.aff1.id),
      tracking: { cid: 'pro' },
    });
    const sent = meta();
    await f.worker.run();
    expect(
      (await f.events(id)).map((e) => [e.eventId, e.pixelId, e.status]),
    ).toEqual([
      [`addpaymentinfo_${id}`, '33333', 'delivered'],
      [`pixgerado_${id}`, '33333', 'delivered'],
    ]);
    // a pixel swap between the two moments never resends what was already born
    await f.pixels.removeMine(
      f.aff1.id,
      'affiliate',
      { platformId: f.platform.id },
      1,
    );
    await f.pay(id);
    await f.worker.run();
    await f.worker.run();
    const rows = await f.events(id);
    expect(rows.map((e) => [e.eventName, e.pixelId])).toEqual([
      ['AddPaymentInfo', '33333'],
      ['PixGerado', '33333'],
      ['Purchase', '11111'],
    ]);
    const mine = sent.filter((s) => s.data[0].event_id.endsWith(id));
    expect(mine).toHaveLength(3);
    const purchase = mine[2].data[0];
    expect(purchase).toMatchObject({
      event_name: 'Purchase',
      event_id: `purchase_${id}`,
      action_source: 'website',
      event_source_url: `https://checkout.local.test/?oferta=${f.offer.code}`,
      user_data: {
        em: [sha('maria@local.test')],
        ph: [sha('5583999998888')],
        fn: [sha('maria')],
        ln: [sha('souza')],
        external_id: [sha('visitor-1')],
        fbp: 'fb.1.1.2',
        client_ip_address: client.ip,
        client_user_agent: client.userAgent,
      },
      custom_data: {
        value: 105,
        currency: 'BRL',
        content_ids: ['pro'],
        order_id: id,
      },
    });
    expect(mine[2].access_token).toBe(TOKEN);
    expect(mine[2].url).not.toContain('EAAB');
    const stored = JSON.stringify(rows.map((r) => ({ ...r, id: '' })));
    for (const secret of [
      'EAAB',
      'maria@local.test',
      '12345678909',
      '83999998888',
    ])
      expect(stored.toLowerCase()).not.toContain(secret.toLowerCase());
  },
);

run('tracking: consent, test mode and renewals', async () => {
  const f = await setup({ consentMode: 'granted-only' });
  await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
  const sent = meta();
  const silent = await f.checkout({ tracking: { consent: '' } });
  const rejected = await f.checkout({ tracking: { consent: 'rejected' } });
  const testing = await f.checkout({ tracking: { test: '1' } });
  // a renewal never goes through the checkout, so it has no context
  const renewal = (await f.sale(undefined)).row.id;
  await f.pay(renewal);
  await f.worker.run();
  const state = async (id: string) => [
    ...new Set((await f.events(id)).map((e) => `${e.status}:${e.payload}`)),
  ];
  expect(await state(silent)).toEqual(['no_consent:null']);
  expect(await state(rejected)).toEqual(['no_consent:null']);
  expect(await state(testing)).toEqual(['test:null']);
  expect(await state(renewal)).toEqual([]);
  // `unless-rejected`: silence sends, refusal still does not
  const config = (await f.tracking.getConfig(f.owner.id, f.platform.id)).data;
  await f.tracking.saveConfig(f.owner.id, f.platform.id, {
    ...config,
    consentMode: 'unless-rejected',
  });
  const quiet = await f.checkout({ tracking: { consent: '' } });
  const refused = await f.checkout({ tracking: { consent: 'rejected' } });
  await f.worker.run();
  expect((await f.events(quiet)).every((e) => e.status === 'delivered')).toBe(
    true,
  );
  expect(await state(refused)).toEqual(['no_consent:null']);
  const ids = [silent, rejected, testing, renewal, refused];
  expect(
    sent.some((s) => ids.some((id) => s.data[0].event_id.endsWith(id))),
  ).toBe(false);
  // an existing customer of the integrator is not a new sale
  const customer = await f.checkout({ tracking: { renewal: '1' } });
  await f.worker.run();
  expect(await state(customer)).toEqual([]);
});

run(
  'tracking: always on where a pixel applies, and nothing is kept without one',
  async () => {
    const f = await setup();
    meta();
    const context = (id: string) =>
      f.prisma.checkoutTrackingContext.findUnique({
        where: { transactionId: id },
      });
    expect(await context(await f.checkout())).toBeNull();
    // only the offer has a pixel
    await f.pixels.saveOffer(f.owner.id, f.offer.id, pixel('22222'));
    const id = await f.checkout({ tracking: { consent: '' } });
    await f.worker.run();
    expect((await f.events(id)).map((e) => [e.pixelId, e.status])).toEqual([
      ['22222', 'delivered'],
      ['22222', 'delivered'],
    ]);
    // an offer outside any platform works with its own pixel
    const alone = await f.prisma.offer.create({
      data: {
        ownerUserId: f.outsider.id,
        createdByUserId: f.outsider.id,
        code: crypto
          .randomUUID()
          .replaceAll('-', '')
          .slice(0, 12)
          .toUpperCase(),
        name: 'Avulsa',
        amountCents: 5000,
        acceptedMethods: ['PIX'],
      } as never,
    });
    await f.pixels.saveOffer(f.outsider.id, alone.id, pixel('77777'));
    const settings = (await f.tracking.publicSettings(alone.code)).data;
    expect(settings).toMatchObject({
      pixels: [{ pixelId: '77777' }],
      consentMode: 'unless-rejected',
    });
    expect(settings.events).toHaveLength(9);
    const { row } = await f.sale(undefined);
    await f.prisma.transaction.update({
      where: { id: row.id },
      data: { offerId: alone.id, paymentMethod: 'PIX' },
    });
    await recordCheckoutContext(f.prisma, {
      transactionId: row.id,
      offerId: alone.id,
      client,
    });
    await f.worker.run();
    expect(
      (await f.events(row.id)).map((e) => [e.pixelId, e.platformId, e.status]),
    ).toEqual([
      ['77777', null, 'delivered'],
      ['77777', null, 'delivered'],
    ]);
    expect(
      (await f.tracking.offerDeliveries(f.outsider.id, alone.id)).data.events,
    ).toHaveLength(2);
    await expect(
      f.tracking.offerDeliveries(f.aff1.id, alone.id),
    ).rejects.toThrow('restritos');
  },
);

run(
  'tracking: the sales webhook lists what the checkout already sent to Meta',
  async () => {
    const f = await setup();
    await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
    await f.pixels.saveMine(
      f.aff1.id,
      'affiliate',
      { platformId: f.platform.id },
      pixel('33333'),
    );
    const { encryptPlatformSecret } =
      await import('../../platform-integrations/platform-secrets');
    await f.prisma.platformIntegration.createMany({
      data: [
        {
          platformId: f.platform.id,
          key: 'WEBHOOK_SECRET',
          encryptedValue: encryptPlatformSecret('segredo-teste'),
        },
        {
          platformId: f.platform.id,
          key: 'WEBHOOK_URL',
          url: 'https://integrador.local.test/hook',
        },
      ] as never,
    });
    const byAffiliate = await f.checkout({ aff: await f.codeOf(f.aff1.id) });
    const direct = await f.checkout();
    const refused = await f.checkout({ tracking: { consent: 'rejected' } });
    for (const id of [byAffiliate, direct, refused]) await f.pay(id);
    meta();
    const sales = new PlatformSalesEventsService(f.prisma as never);
    new PixelEventWorker(f.prisma as never, f.tracking, sales).onModuleInit();
    await sales.run();
    // ainda na fila: não entra
    expect((await metaDeliveries(f.prisma as never, [direct])).size).toBe(0);
    // O metaDelivery só lista o que o checkout já entregou (status delivered).
    // A captura acabou de criar as filas como pending; entrega para que
    // metaDelivery reflita o que já foi para a Meta.
    await f.worker.run();
    const delivered = await metaDeliveries(f.prisma as never, [
      byAffiliate,
      direct,
      refused,
    ]);
    expect(delivered.get(byAffiliate)).toContainEqual({
      event: 'Purchase',
      level: 'affiliate',
      pixelIds: ['33333'],
    });
    expect(delivered.get(direct)).toContainEqual({
      event: 'Purchase',
      level: 'platform',
      pixelIds: ['11111'],
    });
    expect(delivered.get(refused)).toBeUndefined();
    expect((await metaDeliveries(f.prisma as never, [])).size).toBe(0);
  },
);

run('tracking: declined card, boleto and events turned off', async () => {
  const f = await setup({
    events: ['CartaoRecusado', 'BoletoGerado', 'Purchase'],
  });
  await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
  meta();
  const card = await f.checkout({ method: 'CREDIT_CARD', status: 'FAILED' });
  const boleto = await f.checkout({ method: 'BOLETO' });
  const draft = await f.checkout({ status: 'DRAFT' });
  await f.worker.run();
  const names = async (id: string) =>
    (await f.events(id)).map((e) => e.eventName);
  expect(await names(card)).toEqual(['CartaoRecusado']);
  expect(await names(boleto)).toEqual(['BoletoGerado']);
  // not accepted by the acquirer yet
  expect(await names(draft)).toEqual([]);
});

run('tracking: queue retries, isolates pixels and leaks no token', async () => {
  const f = await setup();
  await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
  const co = f.outsider;
  await f.copro.save(f.owner.id, 'plataformas', f.platform.id, {
    basis: 'NET',
    version: 0,
    participants: [{ email: co.email, percentageBps: 500 }],
  });
  await f.pixels.saveMine(
    co.id,
    'coproducer',
    { platformId: f.platform.id },
    pixel('44444'),
  );
  const logs: string[] = [];
  const spies = [
    spyOn(console, 'error'),
    spyOn(process.stdout, 'write'),
    spyOn(process.stderr, 'write'),
  ];
  for (const s of spies)
    s.mockImplementation(
      ((m: unknown) => (logs.push(String(m)), true)) as never,
    );
  const id = await f.checkout();
  const rejection = () =>
    Response.json(
      { error: { code: 190, message: `Malformed access token ${TOKEN}` } },
      { status: 400 },
    );
  const calls = meta((p) => (p === '11111' ? rejection() : ok()));
  await f.worker.run();
  const failing = (await f.events(id)).filter((e) => e.pixelId === '11111');
  expect(failing[0]).toMatchObject({
    status: 'pending',
    attempts: 1,
    lastError: 'Meta HTTP 400 (código 190)',
  });
  const wait = failing[0].nextAttemptAt.getTime() - Date.now();
  expect(wait).toBeGreaterThan(4 * 60_000);
  expect(
    (await f.events(id))
      .filter((e) => e.pixelId === '44444')
      .every((e) => e.status === 'delivered'),
  ).toBe(true);
  // not due yet: nothing goes out again
  const before = calls.length;
  await f.worker.deliverBatch();
  expect(calls.length).toBe(before);
  const due = () =>
    f.prisma.pixelEventOutbox.updateMany({
      where: { transactionId: id, status: 'pending' },
      data: { nextAttemptAt: new Date(0) },
    });
  // network failure is repeated once at once, with the same event id
  let first = true;
  const again = meta(() => {
    if (!first) return ok();
    first = false;
    return new TypeError('fetch failed');
  });
  await due();
  await f.worker.deliverBatch(1);
  const sentIds = again
    .map((s) => s.data[0].event_id)
    .filter((e) => e.endsWith(id));
  expect(sentIds).toHaveLength(3);
  expect(new Set(sentIds).size).toBe(2);
  expect((await f.events(id)).every((e) => e.status === 'delivered')).toBe(
    true,
  );
  // gives up when Meta would no longer accept the event
  await f.prisma.pixelEventOutbox.updateMany({
    where: { transactionId: id, pixelId: '11111' },
    data: { status: 'pending', attempts: 20, nextAttemptAt: new Date(0) },
  });
  meta(() => rejection());
  await f.worker.deliverBatch(1);
  expect(
    (await f.events(id))
      .filter((e) => e.pixelId === '11111')
      .map((e) => e.status),
  ).toEqual(['failed', 'failed']);
  // a removed pixel cancels what is queued instead of falling to another level
  await f.prisma.pixelEventOutbox.updateMany({
    where: { transactionId: id, pixelId: '44444' },
    data: { status: 'pending', nextAttemptAt: new Date(0) },
  });
  await f.pixels.removeMine(
    co.id,
    'coproducer',
    { platformId: f.platform.id },
    1,
  );
  const none = meta();
  await f.worker.deliverBatch(1);
  expect(none.filter((s) => s.data[0].event_id.endsWith(id))).toEqual([]);
  expect(
    (await f.events(id))
      .filter((e) => e.pixelId === '44444')
      .map((e) => e.status),
  ).toEqual(['cancelled', 'cancelled']);
  for (const s of spies) s.mockRestore();
  expect(logs.join('\n')).not.toContain('EAAB');
  // the panel shows the state, never the payload
  const shown = JSON.stringify(
    await f.tracking.deliveries(f.owner.id, f.platform.id),
  );
  expect(shown).toContain('AddPaymentInfo');
  expect(shown).not.toContain('user_data');
  await expect(f.tracking.deliveries(co.id, f.platform.id)).rejects.toThrow(
    'restritos',
  );
  // retention
  await f.worker.purge(Date.now() + 15 * 86_400_000);
  expect((await f.events(id)).every((e) => e.payload === null)).toBe(true);
});

run(
  'tracking: page events take prices from the server and are validated',
  async () => {
    const f = await setup({
      events: ['PageView', 'InitiateCheckout', 'AddToCart', 'PixCopiado'],
    });
    await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
    const consent = { consent: 'granted' };
    const send = async (body: Record<string, unknown>) => {
      const eventId = crypto.randomUUID();
      await f.tracking.browserEvent(
        f.offer.code,
        { eventId, tracking: consent, ...body },
        client,
      );
      return f.prisma.pixelEventOutbox.findFirst({ where: { eventId } });
    };
    const product = await f.prisma.product.create({
      data: { ownerUserId: f.owner.id, name: 'Bump' } as never,
    });
    await f.prisma.offerFunnelItem.create({
      data: {
        offerId: f.offer.id,
        productId: product.id,
        role: 'BUMP',
        amountCents: 1990,
      } as never,
    });
    expect((await send({ name: 'PageView' }))?.status).toBe('pending');
    expect(
      (await send({ name: 'InitiateCheckout', value: 1 }))?.payload,
    ).toMatchObject({
      custom_data: { value: 100, content_ids: [f.offer.code] },
    });
    expect(
      (await send({ name: 'AddToCart', bump: product.id }))?.payload,
    ).toMatchObject({
      custom_data: { value: 19.9, content_ids: [product.id] },
    });
    const id = await f.checkout();
    expect(
      (await send({ name: 'PixCopiado', transactionId: id }))?.payload,
    ).toMatchObject({
      custom_data: { value: 105, order_id: id },
    });
    // someone else's item or order, no consent
    expect(await send({ name: 'AddToCart', bump: 'outro' })).toBeNull();
    expect(
      await send({ name: 'PixCopiado', transactionId: crypto.randomUUID() }),
    ).toBeNull();
    expect((await send({ name: 'PageView', tracking: {} }))?.status).toBe(
      'pending',
    );
    expect(
      await send({ name: 'PageView', tracking: { consent: 'rejected' } }),
    ).toBeNull();
    expect(
      await send({ name: 'PageView', tracking: { renewal: '1' } }),
    ).toBeNull();
    // the integrator already reported the checkout of this visit
    expect(
      await send({ name: 'InitiateCheckout', tracking: { ic: '1' } }),
    ).toBeNull();
    expect(
      await send({ name: 'PageView', tracking: { ic: '1' } }),
    ).not.toBeNull();
    await expect(send({ name: 'Purchase' })).rejects.toThrow('Evento inválido');
    await expect(send({ name: 'PageView', eventId: 'x' })).rejects.toThrow(
      'Identificador',
    );
  },
);

run('tracking: configuration permissions, validation and version', async () => {
  const f = await setup();
  const config = (await f.tracking.getConfig(f.admin.id, f.platform.id)).data;
  expect(config).toMatchObject({ version: 0, consentMode: 'unless-rejected' });
  expect(config.events).toHaveLength(9);
  await f.tracking.saveConfig(f.owner.id, f.platform.id, config);
  await expect(f.tracking.getConfig(f.aff1.id, f.platform.id)).rejects.toThrow(
    'restritos',
  );
  await expect(
    f.tracking.saveConfig(f.owner.id, f.platform.id, { ...config, version: 0 }),
  ).rejects.toThrow('outra sessão');
  await expect(
    f.tracking.saveConfig(f.owner.id, f.platform.id, {
      ...config,
      events: ['Lead'],
    }),
  ).rejects.toThrow('eventos');
});

run(
  'tracking: upsell/downsell payment events link to the original purchase',
  async () => {
    const f = await setup();
    await f.pixels.savePlatform(f.owner.id, f.platform.id, pixel('11111'));
    const sent = meta();

    // ── compra original ────────────────────────────────────────────────
    const original = await f.checkout();
    await f.pay(original);

    // charge da compra original, já paga (a charge do upsell vai apontar para ela)
    const originalCharge = await f.prisma.charge.create({
      data: {
        id: 'charge-original',
        offerId: f.offer.id,
        ownerUserId: f.owner.id,
        amountCents: 10500,
        currency: 'BRL',
        status: 'PAID',
        method: 'PIX',
        transactionId: original,
        snapshot: {
          items: [{ role: 'MAIN', productId: 'main-p', amountCents: 10500 }],
        },
      } as never,
    });

    // ── transação de upsell (nova compra, ligada à original) ───────────
    const up = await f.prisma.transaction.create({
      data: {
        userId: f.owner.id,
        amount: 55,
        netAmount: 50,
        status: 'COMPLETED',
        settlementBasis: 'FINAL_NET',
        platformTag: f.platform.tag,
        offerId: f.offer.id,
        paymentMethod: 'PIX',
        customerEmail: 'maria@local.test',
        customerPhone: '83999998888',
        customerName: 'Maria Clara Souza',
        customerDocument: '12345678909',
        paidAt: new Date(),
        financialSnapshot: {
          affiliate: { code: 'AFF123' },
        } as never,
      } as never,
    });
    await recordCheckoutContext(f.prisma, {
      transactionId: up,
      offerId: f.offer.id,
      tracking: { consent: 'granted' },
      client,
    });
    // charge do upsell referencia a charge da compra original
    await f.prisma.charge.create({
      data: {
        id: 'charge-upsell',
        offerId: f.offer.id,
        ownerUserId: f.owner.id,
        amountCents: 5000,
        currency: 'BRL',
        status: 'PAID',
        method: 'PIX',
        transactionId: up,
        snapshot: {
          parentChargeId: originalCharge.id,
          items: [{ role: 'UPSELL', productId: 'up-p', amountCents: 5000 }],
        },
      } as never,
    });

    await f.worker.run();

    const rows = await f.events(up);
    expect(rows.map((e) => e.eventName)).toContain('Purchase');
    const purchaseRow = rows.find((e) => e.eventName === 'Purchase');
    const payload = purchaseRow?.payload as Record<string, any> | null;
    expect(payload).not.toBeNull();
    expect(payload.custom_data.content_category).toBe('upsell');
    expect(payload.custom_data.parent_charge_id).toBe(originalCharge.id);
    expect(payload.custom_data.parent_transaction_id).toBe(original);
    // valor base do item do funil (sem juros de parcelamento)
    expect(payload.custom_data.value).toBe(50);

    // o evento foi de fato disparado para o pixel da plataforma
    const mine = sent.filter((s) => s.data[0].event_id === `purchase_${up}`);
    expect(mine).toHaveLength(1);
    expect(mine[0].data[0].custom_data.parent_charge_id).toBe(
      originalCharge.id,
    );
    expect(mine[0].data[0].custom_data.parent_transaction_id).toBe(original);
    expect(mine[0].data[0].custom_data.value).toBe(50);

    // um downsell também carrega a ligação
    const down = await f.prisma.transaction.create({
      data: {
        userId: f.owner.id,
        amount: 35,
        netAmount: 30,
        status: 'COMPLETED',
        settlementBasis: 'FINAL_NET',
        platformTag: f.platform.tag,
        offerId: f.offer.id,
        paymentMethod: 'PIX',
        customerEmail: 'maria@local.test',
        customerPhone: '83999998888',
        customerName: 'Maria Clara Souza',
        customerDocument: '12345678909',
        paidAt: new Date(),
        financialSnapshot: {
          affiliate: { code: 'AFF123' },
        } as never,
      } as never,
    });
    await recordCheckoutContext(f.prisma, {
      transactionId: down,
      offerId: f.offer.id,
      tracking: { consent: 'granted' },
      client,
    });
    await f.prisma.charge.create({
      data: {
        id: 'charge-downsell',
        offerId: f.offer.id,
        ownerUserId: f.owner.id,
        amountCents: 3000,
        currency: 'BRL',
        status: 'PAID',
        method: 'PIX',
        transactionId: down,
        snapshot: {
          parentChargeId: originalCharge.id,
          items: [{ role: 'DOWNSELL', productId: 'down-p', amountCents: 3000 }],
        },
      } as never,
    });

    await f.worker.run();

    const downRows = await f.events(down);
    const downRow = downRows.find((e) => e.eventName === 'Purchase');
    const downPayload = downRow?.payload as Record<string, any> | null;
    expect(downPayload?.custom_data.content_category).toBe('downsell');
    expect(downPayload?.custom_data.parent_charge_id).toBe(originalCharge.id);
    expect(downPayload?.custom_data.parent_transaction_id).toBe(original);
    expect(downPayload?.custom_data.value).toBe(30);
  },
);
