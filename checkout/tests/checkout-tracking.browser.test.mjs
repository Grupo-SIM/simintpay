import { afterAll, beforeAll, expect, test } from 'bun:test';
import { cpSync } from 'node:fs';
import { chromium } from 'playwright-core';

/** Built checkout (`bun run test:browser` builds it first) with the API and Meta answered here; nothing leaves the machine. */
const PORT = 3000 + Math.floor(Math.random() * 20000) + 1000;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = 'http://api.local.test';
let server;

beforeAll(async () => {
  // Same layout the Dockerfile assembles around the standalone server.
  const app = `${import.meta.dir}/../.next/standalone/checkout`;
  cpSync(`${app}/../../static`, `${app}/.next/static`, { recursive: true });
  cpSync(`${app}/../../../public`, `${app}/public`, { recursive: true });
  server = Bun.spawn(['node', 'server.js'], {
    cwd: app,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      HOSTNAME: '127.0.0.1',
    },
    stdout: 'ignore',
    stderr: 'ignore',
  });
  // Each try has its own limit: a request caught mid-startup may never be answered.
  const deadline = Date.now() + 20000;
  const up = () =>
    fetch(ORIGIN, { signal: AbortSignal.timeout(8000) }).then(
      (r) => r.ok,
      () => false,
    );
  while (!(await up())) {
    if (Date.now() > deadline) throw new Error('Checkout did not start');
    await Bun.sleep(300);
  }
}, 30000);
afterAll(async () => {
  server?.kill();
  await server?.exited;
});

const offer = {
  code: 'OFERTA',
  name: 'Curso',
  description: null,
  amountCents: 10000,
  acceptedMethods: ['PIX'],
  maxInstallments: 1,
  renewalMode: 'NONE',
  intervalType: null,
  intervalCount: null,
  products: [],
  bumps: [
    {
      code: 'bump-1',
      role: 'BUMP',
      name: 'Bônus',
      description: null,
      amountCents: 1990,
    },
  ],
};
const ALL = [
  'PageView',
  'InitiateCheckout',
  'AddToCart',
  'PixCopiado',
  'AddPaymentInfo',
  'PixGerado',
  'Purchase',
];
const BUYER =
  'name=Maria+Souza&email=maria@local.test&document=12345678909&phone=83999998888';

async function open(query, { settings, broken = false } = {}) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.fbCalls = [];
    let real;
    Object.defineProperty(window, 'fbq', {
      configurable: true,
      get: () => real,
      set: (value) => {
        real = Object.assign((...args) => {
          window.fbCalls.push(args);
        }, value);
      },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const seen = { server: [], charges: [], scripts: [], settings: [] };
  let paid = false;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
    };
    if (url.origin === ORIGIN) return route.continue();
    if (url.hostname === 'connect.facebook.net') {
      seen.scripts.push(await page.evaluate(() => location.href));
      return broken
        ? route.abort()
        : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (url.origin !== API) return route.abort();
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) =>
      route.fulfill({ status, json: body, headers: cors });
    const path = url.pathname;
    if (path === '/ofertas/public/OFERTA') return json(offer);
    if (path.endsWith('/pricing'))
      return json({ pixAmount: url.search ? 119.9 : 100, options: [] });
    if (path.endsWith('/rastreio')) {
      seen.settings.push(url.search);
      return broken
        ? json({ message: 'erro' }, 500)
        : json({
            data: settings ?? {
              pixels: [{ pixelId: '12345' }],
              events: ALL,
              consentMode: 'granted-only',
            },
          });
    }
    if (path.endsWith('/rastreio/eventos')) {
      seen.server.push(route.request().postDataJSON());
      return json({ data: { accepted: true } }, 202);
    }
    if (path.endsWith('/charge')) {
      seen.charges.push(route.request().postDataJSON());
      return json({
        id: 'dom-1',
        transactionId: 'tx-1',
        chargeId: 'ch-1',
        status: 'pending',
        pixContent: '000201PIX',
        amount: 119.9,
      });
    }
    if (path.endsWith('/status'))
      return json({ status: paid ? 'COMPLETED' : 'PENDING' });
    return route.abort();
  });
  await page.goto(`${ORIGIN}/?oferta=OFERTA&${query}`, {
    waitUntil: 'domcontentloaded',
  });
  const names = () =>
    page.evaluate(() =>
      window.fbCalls
        .filter((c) => c[0].startsWith('trackSingle'))
        .map((c) => c[2]),
    );
  return {
    page,
    seen,
    names,
    pay: () => {
      paid = true;
    },
    close: () => browser.close(),
  };
}

/** Marks the bump and waits for the new total. */
async function addBump(page) {
  await page.getByRole('button', { name: '+ Adicionar' }).click();
  await page
    .getByText(/119,90/)
    .filter({ visible: true })
    .first()
    .waitFor();
}

/** Bump, PIX, copy and payment, as a buyer does. */
async function buy({ page, pay }) {
  await addBump(page);
  await page.getByRole('button', { name: 'Efetuar pagamento' }).first().click();
  await page.getByRole('button', { name: 'Copiar código PIX' }).click();
  pay();
  await page
    .getByText(/pagos com sucesso/)
    .filter({ visible: true })
    .first()
    .waitFor();
}

test('full PIX purchase: each event once in the browser, page events also to the server, no buyer data in the address', async () => {
  const t = await open(`consent=granted&aff=ABC123&cid=pro&${BUYER}`);
  await t.page.waitForFunction(() => window.fbCalls.length >= 4);
  // the address was cleaned before Meta's script was requested, and the form kept the data
  for (let i = 0; i < 50 && !t.seen.scripts.length; i++) await Bun.sleep(100);
  expect(t.seen.scripts).toHaveLength(1);
  for (const secret of ['12345678909', 'maria', '83999998888'])
    expect(t.seen.scripts[0].toLowerCase()).not.toContain(secret);
  expect(t.seen.scripts[0]).toContain('aff=ABC123');
  expect(
    await t.page.locator('input').evaluateAll((all) => all.map((i) => i.value)),
  ).toContain('maria@local.test');
  expect(t.seen.settings).toEqual(['?aff=ABC123']);
  await buy(t);
  expect(await t.names()).toEqual(
    ALL.filter((n) => n !== 'PixCopiado' && n !== 'Purchase').concat(
      'PixCopiado',
      'Purchase',
    ),
  );
  const calls = await t.page.evaluate(() => window.fbCalls);
  const call = (name) => calls.find((c) => c[2] === name);
  expect(call('Purchase')).toEqual([
    'trackSingle',
    '12345',
    'Purchase',
    expect.objectContaining({
      value: 119.9,
      content_ids: ['pro', 'bump-1'],
      order_id: 'tx-1',
    }),
    { eventID: 'purchase_tx-1' },
  ]);
  expect(call('PixGerado')[4]).toEqual({ eventID: 'pixgerado_tx-1' });
  // payment events are the server's own job: the page only reports page events, with the same id
  expect(t.seen.server.map((e) => e.name)).toEqual([
    'PageView',
    'InitiateCheckout',
    'AddToCart',
    'PixCopiado',
  ]);
  for (const event of t.seen.server)
    expect(call(event.name)[4].eventID).toBe(event.eventId);
  expect(JSON.stringify(calls)).not.toContain('maria');
  expect(t.seen.charges[0].tracking).toMatchObject({
    aff: 'ABC123',
    consent: 'granted',
    cid: 'pro',
  });
  await t.close();
}, 30000);

test('no consent, refusal, no pixel and existing customer load nothing; test mode only tells the server', async () => {
  const off = { pixels: [], events: [], consentMode: 'granted-only' };
  for (const [query, settings] of [
    ['', undefined],
    ['consent=rejected', undefined],
    ['consent=granted&renewal=1', undefined],
    ['consent=granted', off],
  ]) {
    const t = await open(query, { settings });
    await addBump(t.page);
    expect(t.seen.scripts).toEqual([]);
    expect(t.seen.server).toEqual([]);
    await t.close();
  }
  const t = await open('consent=granted&test=1&ic=1');
  await addBump(t.page);
  expect(t.seen.scripts).toEqual([]);
  expect(t.seen.server.map((e) => [e.name, e.tracking.test])).toEqual([
    ['PageView', '1'],
    ['AddToCart', '1'],
  ]);
  await t.close();
}, 30000);

test('tracking down or blocked never gets in the way of the payment', async () => {
  const t = await open(`consent=granted&${BUYER}`, { broken: true });
  await buy(t);
  expect(t.seen.charges).toHaveLength(1);
  await t.close();
}, 30000);
