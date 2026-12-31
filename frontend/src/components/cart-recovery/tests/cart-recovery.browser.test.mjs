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
      });
      await expect(general).toHaveAttribute('aria-checked', 'true');
      await general.click();
      await expect(general).toHaveAttribute('aria-checked', 'false');
      const platform = page.getByRole('switch', {
        name: 'Recuperação de carrinho em Loja Sim',
      });
      await expect(platform).toHaveAttribute('aria-checked', 'true');
      await platform.click();
      await expect(platform).toHaveAttribute('aria-checked', 'false');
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
