import { afterAll, beforeAll, expect, test } from 'bun:test';
import { cpSync } from 'node:fs';
import { chromium } from 'playwright-core';

/** Built checkout with the API answered here (see checkout-tracking.browser.test.mjs). */
const PORT = 3000 + Math.floor(Math.random() * 20000) + 1000;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = 'http://api.local.test';
let server;
let browser;

beforeAll(async () => {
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
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });
}, 40000);
afterAll(async () => {
  await browser?.close();
  server?.kill();
  await server?.exited;
});

const item = (code, name, amountCents) => ({
  code,
  name,
  description: null,
  amountCents,
});
const funnel = (offerCode, role, code, amountCents) => ({
  ...item(code, code, amountCents),
  role,
  offerCode,
});
const cart = {
  code: 'CAR-1',
  cart: true,
  name: '2 produtos',
  description: null,
  amountCents: 8000,
  acceptedMethods: ['PIX'],
  maxInstallments: 1,
  renewalMode: 'NONE',
  intervalType: null,
  intervalCount: null,
  products: [item('a', 'Livro A', 3000), item('b', 'Livro B', 5000)],
  bumps: [
    funnel('A', 'BUMP', 'Bump A', 1000),
    funnel('A', 'UPSELL', 'Upsell A', 2000),
    funnel('A', 'DOWNSELL', 'Downsell A', 1500),
    funnel('B', 'UPSELL', 'Upsell B', 2500),
  ],
};

async function open(answer) {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const charges = [];
  let paid = false;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
    };
    if (url.origin === ORIGIN) return route.continue();
    if (url.origin !== API) return route.abort();
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    const json = (body, status = 200) =>
      route.fulfill({ status, json: body, headers });
    if (url.pathname === '/ofertas/public/CAR-1')
      return json(answer.body, answer.status);
    if (url.pathname.endsWith('/pricing'))
      return json({ pixAmount: url.search ? 90 : 80, options: [] });
    if (url.pathname.endsWith('/charge')) {
      charges.push([url.pathname, route.request().postDataJSON()]);
      return json({
        id: `dom-${charges.length}`,
        transactionId: `tx-${charges.length}`,
        chargeId: 'ch-1',
        status: 'pending',
        pixContent: '000201PIX',
        amount: 90,
      });
    }
    if (url.pathname.endsWith('/status'))
      return json({ status: paid ? 'COMPLETED' : 'PENDING' });
    return json({}, 404);
  });
  await page.goto(
    `${ORIGIN}/?carrinho=CAR-1&name=Maria+Souza&email=maria@local.test&document=12345678909&phone=83999998888`,
    { waitUntil: 'domcontentloaded' },
  );
  return { page, charges, pay: () => (paid = true) };
}
const visible = (page, text) =>
  page.getByText(text).filter({ visible: true }).first().waitFor();
const shot = (page, name) =>
  process.env.SHOTS
    ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
    : undefined;

test('cart: every item in one payment, then the funnel of each one', async () => {
  const { page, charges, pay } = await open({ body: cart });
  await visible(page, 'Livro A');
  await visible(page, 'Livro B');
  expect(await page.getByText(/cupom/i).count()).toBe(0);
  await page.getByRole('button', { name: '+ Adicionar' }).click();
  await visible(page, /90,00/);
  await shot(page, 'carrinho');
  await page.getByRole('button', { name: 'Efetuar pagamento' }).first().click();
  await page.getByRole('button', { name: 'Copiar código PIX' }).waitFor();
  pay();
  await visible(page, 'Upsell A');
  await shot(page, 'upsell');
  await page
    .getByRole('button', { name: /Seguir sem esta oferta/ })
    .filter({ visible: true })
    .click();
  await visible(page, 'Downsell A');
  await page
    .getByRole('button', { name: /finalizar meu pedido/ })
    .filter({ visible: true })
    .click();
  await visible(page, 'Upsell B');
  await page
    .getByRole('button', { name: /Sim, adicionar/ })
    .filter({ visible: true })
    .click();
  await visible(page, /pagos com sucesso/);
  expect(charges.map(([path]) => path)).toEqual([
    '/ofertas/public/CAR-1/charge',
    '/ofertas/public/B/charge',
  ]);
  expect(charges[0][1].bumpCodes).toEqual(['Bump A']);
  expect(charges[1][1]).toMatchObject({
    parentChargeId: 'ch-1',
    funnelProductId: 'Upsell B',
  });
  await page.close();
}, 60000);

test('cart: tells the buyer why it cannot be paid', async () => {
  const { page } = await open({
    status: 400,
    body: { message: '"Livro A" não está mais disponível' },
  });
  await visible(page, 'Carrinho indisponível');
  await visible(page, '"Livro A" não está mais disponível');
  await page.close();
}, 30000);
