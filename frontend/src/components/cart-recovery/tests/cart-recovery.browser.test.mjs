import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';

async function serve() {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/browser-entry.tsx'],
    target: 'browser',
    define: {
      'process.env': '{}',
      'process.env.NEXT_PUBLIC_API_BASE_URL': '"/api"',
      'process.env.NODE_ENV': '"test"',
    },
  });
  if (!bundle.success) throw new Error(bundle.logs.join('\n'));
  const script = await bundle.outputs[0].text();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new Response(
        new URL(request.url).pathname === '/app.js'
          ? script
          : '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/app.js"></script>',
        {
          headers: {
            'Content-Type':
              new URL(request.url).pathname === '/app.js'
                ? 'text/javascript'
                : 'text/html; charset=utf-8',
          },
        },
      ),
  });
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ['--no-sandbox', '--disable-background-networking', '--disable-gpu'],
  });
  return { server, browser };
}

/** Waits for the switch to reach the state; times out (and fails) otherwise. */
const checked = (locator, value) =>
  locator.and(locator.page().locator(`[aria-checked="${value}"]`)).waitFor();

test('seller can turn cart recovery off for all offers and per platform', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      const writes = [];
      const state = {
        seller: { enabled: true },
        platforms: [
          {
            tag: 'SIM',
            name: 'Loja Sim',
            adminEnabled: true,
            sellerEnabled: true,
            effectiveEnabled: true,
          },
        ],
      };
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        if (url.pathname === '/api/cart-recovery/settings') {
          if (route.request().method() === 'PATCH') {
            const body = route.request().postDataJSON();
            writes.push(body);
            if (typeof body.enabled === 'boolean')
              state.seller.enabled = body.enabled;
            for (const entry of body.platforms ?? [])
              state.platforms[0].effectiveEnabled = entry.enabled;
          }
          return route.fulfill({ json: state });
        }
        return route.abort();
      });
      await page.goto(`http://127.0.0.1:${server.port}/`);
      const general = page.getByRole('switch', {
        name: 'Recuperação de carrinho',
        exact: true,
      });
      await checked(general, 'true');
      await general.click();
      await checked(general, 'false');
      const platform = page.getByRole('switch', {
        name: 'Recuperação de carrinho em Loja Sim',
      });
      await checked(platform, 'true');
      await platform.click();
      await checked(platform, 'false');
      expect(writes).toEqual([
        { enabled: false },
        { platforms: [{ tag: 'SIM', enabled: false }] },
      ]);
      const box = await page
        .getByRole('heading', { name: 'Recuperação de carrinho' })
        .boundingBox();
      expect(box?.height).toBeGreaterThan(0);
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
});

test('panel shows the recovery report', async () => {
  const { server, browser } = await serve();
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(30000);
      await page.route('**/api/**', (route) =>
        route.fulfill({
          json: route.request().url().includes('/report')
            ? {
                carts: 12,
                contacted: 9,
                replied: 4,
                recovered: 3,
                recoveredValue: 300,
                recoveryShare: 105,
                reversedShare: 35,
              }
            : {
                data: [],
                meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
              },
        }),
      );
      await page.goto(`http://127.0.0.1:${server.port}/painel`);
      const text = await page.getByLabel('Resumo da recuperação').innerText();
      expect(text.replace(/\s+/g, ' ')).toBe(
        'Carrinhos 12 Contatados 9 Responderam 4 Recuperados 3 Valor recuperado R$ 300,00 Coparticipação R$ 70,00',
      );
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
});
