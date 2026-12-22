import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';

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
  const css = process.env.PIXELS_SCREENSHOT_CSS
    ? await Bun.file(process.env.PIXELS_SCREENSHOT_CSS).text()
    : '';
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new Response(
        new URL(request.url).pathname === '/app.js'
          ? script
          : `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script>`,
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
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable',
    headless: true,
    args: ['--no-sandbox', '--disable-background-networking', '--disable-gpu'],
  });
  return { server, browser };
}

const me = {
  data: {
    id: 'owner',
    email: 'owner@local.test',
    isAdmin: false,
    clientStatus: 'APPROVED',
  },
};
const none = {
  version: 0,
  pixelId: null,
  configured: false,
  tokenHint: null,
  isActive: false,
  updatedAt: null,
};
const TOKEN = 'EAABsbCS1iHgBO0123456789abcdefWXYZ';

test('owner configures platform and affiliate pixels; the token is never shown and a blank token keeps it', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      const puts = [];
      let platformPixel = none;
      let ana = none;
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        const method = route.request().method();
        const path = url.pathname.replace('/api', '');
        if (path === '/auth/me') return route.fulfill({ json: me });
        if (path === '/comissoes/rastreio/plataformas/p1/codigos')
          return route.fulfill({
            json: {
              data: {
                affiliates: [
                  { code: 'ANA12345', name: 'Ana Souza', pixel: ana },
                  { code: 'BETO9999', name: 'Beto Lima', pixel: none },
                ],
              },
            },
          });
        if (path === '/comissoes/rastreio/plataformas/p1/codigos/ANA12345') {
          if (method === 'PUT') {
            const body = route.request().postDataJSON();
            puts.push(['ana', body]);
            ana = {
              version: ana.version + 1,
              pixelId: body.pixelId,
              configured: true,
              tokenHint: '••••WXYZ',
              isActive: body.isActive,
              updatedAt: '2026-12-21T12:00:00.000Z',
            };
          }
          return route.fulfill({ json: { data: ana } });
        }
        if (path === '/comissoes/rastreio/plataformas/p1') {
          if (method === 'PUT') {
            const body = route.request().postDataJSON();
            puts.push(['platform', body]);
            platformPixel = {
              version: platformPixel.version + 1,
              pixelId: body.pixelId,
              configured: true,
              tokenHint: body.capiToken
                ? `••••${body.capiToken.slice(-4)}`
                : platformPixel.tokenHint,
              isActive: body.isActive,
              updatedAt: '2026-12-21T12:00:00.000Z',
            };
          }
          return route.fulfill({ json: { data: platformPixel } });
        }
        if (path === '/comissoes/rastreio/meus')
          return route.fulfill({ json: { data: { platforms: [] } } });
        return route.fulfill({ status: 404, json: { message: path } });
      });
      await page.goto(server.url.href);
      await page.getByRole('button', { name: 'Pixel', exact: true }).click();
      await page.getByLabel('ID do pixel').first().waitFor();
      expect(await page.getByText('Ana Souza').count()).toBe(1);
      // new pixel needs the token
      await page.getByLabel('ID do pixel').first().fill('123456789012345');
      expect(
        await page
          .getByRole('button', { name: 'Salvar pixel' })
          .first()
          .isDisabled(),
      ).toBe(true);
      await page.getByLabel('Token da API de Conversões').first().fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).first().click();
      await page
        .getByPlaceholder('••••WXYZ (em branco mantém o atual)')
        .first()
        .waitFor();
      expect(puts[0][1]).toMatchObject({
        version: 0,
        pixelId: '123456789012345',
        capiToken: TOKEN,
      });
      // the token is never rendered back
      expect(await page.content()).not.toContain(TOKEN);
      expect(
        await page.locator('input[type=password]').first().inputValue(),
      ).toBe('');
      // edit with blank token keeps it
      await page.getByLabel('ID do pixel').first().fill('99999');
      await page.getByRole('button', { name: 'Salvar pixel' }).first().click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(puts[1][1]).toMatchObject({
        version: 1,
        pixelId: '99999',
        capiToken: '',
      });
      // affiliate list: state and edit
      expect(await page.getByText('Sem pixel').count()).toBeGreaterThan(0);
      await page
        .getByRole('button', { name: 'Editar pixel de Ana Souza' })
        .click();
      const aff = page.getByLabel('ID do pixel').nth(1);
      await aff.fill('55555');
      await page.getByLabel('Token da API de Conversões').nth(1).fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).nth(1).click();
      await page.getByText('55555 ·', { exact: false }).waitFor();
      expect(puts[2][0]).toBe('ana');
      if (process.env.PIXELS_SCREENSHOT_CSS)
        await page.screenshot({
          path: `/tmp/pixels-owner-${viewport.width}.png`,
          fullPage: true,
        });
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 180000);

test('affiliate edits only their own pixel per platform', async () => {
  const { server, browser } = await serve();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(30000);
    let mine = none;
    const puts = [];
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (!url.pathname.startsWith('/api')) return route.continue();
      const path = url.pathname.replace('/api', '');
      if (path === '/auth/me') return route.fulfill({ json: me });
      if (path === '/comissoes/rastreio/meus')
        return route.fulfill({
          json: {
            data: {
              platforms: [
                {
                  platformId: 'p9',
                  name: 'Loja',
                  code: 'ANA12345',
                  pixel: mine,
                },
              ],
            },
          },
        });
      if (path === '/comissoes/rastreio/meus/p9') {
        if (route.request().method() === 'PUT') {
          const body = route.request().postDataJSON();
          puts.push(body);
          mine = {
            version: 1,
            pixelId: body.pixelId,
            configured: true,
            tokenHint: '••••WXYZ',
            isActive: true,
            updatedAt: '2026-12-21T12:00:00.000Z',
          };
        }
        return route.fulfill({ json: { data: mine } });
      }
      return route.fulfill({ status: 404, json: { message: path } });
    });
    await page.goto(server.url.href);
    await page.getByText('Meu pixel Meta').waitFor();
    await page.getByRole('button', { name: 'Configurar pixel' }).click();
    await page.getByLabel('ID do pixel').fill('777777');
    await page.getByLabel('Token da API de Conversões').fill(TOKEN);
    await page.getByRole('button', { name: 'Salvar pixel' }).click();
    await page.getByText('777777 · ativo', { exact: false }).waitFor();
    expect(puts).toEqual([
      { version: 0, pixelId: '777777', capiToken: TOKEN, isActive: true },
    ]);
    expect(await page.content()).not.toContain(TOKEN);
    if (process.env.PIXELS_SCREENSHOT_CSS)
      await page.screenshot({
        path: '/tmp/pixels-affiliate-390.png',
        fullPage: true,
      });
    await page.close();
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 180000);
