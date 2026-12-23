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
  updatedAt: null,
};
const TOKEN = 'EAABsbCS1iHgBO0123456789abcdefWXYZ';

const stamp = '2026-12-21T12:00:00.000Z';
const saved = (body, previous) => ({
  version: previous.version + 1,
  pixelId: body.pixelId,
  configured: true,
  tokenHint: body.capiToken
    ? `••••${body.capiToken.slice(-4)}`
    : previous.tokenHint,
  updatedAt: stamp,
});

test('owner edits only the platform pixel (no toggle, no affiliate list); token never shown; remove', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      const puts = [];
      const deletes = [];
      let platformPixel = none;
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        const method = route.request().method();
        const path = url.pathname.replace('/api', '');
        if (path === '/auth/me') return route.fulfill({ json: me });
        if (path === '/comissoes/rastreio/plataformas/p1') {
          if (method === 'PUT') {
            const body = route.request().postDataJSON();
            puts.push(body);
            platformPixel = saved(body, platformPixel);
          }
          if (method === 'DELETE') {
            deletes.push(url.search);
            platformPixel = none;
          }
          return route.fulfill({ json: { data: platformPixel } });
        }
        return route.fulfill({ status: 404, json: { message: path } });
      });
      await page.goto(server.url.href);
      await page.getByRole('button', { name: 'Pixel', exact: true }).click();
      await page.getByLabel('ID do pixel').first().waitFor();
      // only the level's own pixel: no affiliate list, no active toggle, no remove before it exists
      expect(await page.getByText('Pixel dos afiliados').count()).toBe(0);
      expect(await page.getByText('Ativo: recebe').count()).toBe(0);
      expect(await page.getByRole('switch').count()).toBe(0);
      expect(
        await page.getByRole('button', { name: 'Remover pixel' }).count(),
      ).toBe(0);
      await page.getByLabel('ID do pixel').fill('123456789012345');
      expect(
        await page.getByRole('button', { name: 'Salvar pixel' }).isDisabled(),
      ).toBe(true);
      await page.getByLabel('Token da API de Conversões').fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).click();
      await page
        .getByPlaceholder('••••WXYZ (em branco mantém o atual)')
        .waitFor();
      expect(puts[0]).toEqual({
        version: 0,
        pixelId: '123456789012345',
        capiToken: TOKEN,
      });
      expect(await page.content()).not.toContain(TOKEN);
      expect(await page.locator('input[type=password]').inputValue()).toBe('');
      // blank token keeps it
      await page.getByLabel('ID do pixel').fill('99999');
      await page.getByRole('button', { name: 'Salvar pixel' }).click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(puts[1]).toEqual({ version: 1, pixelId: '99999', capiToken: '' });
      if (process.env.PIXELS_SCREENSHOT_CSS)
        await page.screenshot({
          path: `/tmp/pixels-owner-${viewport.width}.png`,
          fullPage: true,
        });
      // remove needs a confirmation click and sends the seen version
      await page.getByRole('button', { name: 'Remover pixel' }).click();
      expect(deletes).toEqual([]);
      await page
        .getByRole('button', { name: 'Confirmar remover pixel' })
        .click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel removido'),
      );
      expect(deletes).toEqual(['?version=2']);
      expect(await page.getByLabel('ID do pixel').inputValue()).toBe('');
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 180000);

test('participant edits only their own pixels (affiliate and coproducer), never the owner level', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      const state = { indicacao: none, parceria: none };
      const calls = [];
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        const method = route.request().method();
        const path = url.pathname.replace('/api', '');
        if (path === '/auth/me') return route.fulfill({ json: me });
        if (path === '/comissoes/rastreio/meus/p9')
          return route.fulfill({
            json: {
              data: {
                platformId: 'p9',
                name: 'Loja',
                affiliate: { code: 'ANA12345', pixel: state.indicacao },
                coproducer: { pixel: state.parceria },
              },
            },
          });
        const match = path.match(
          /^\/comissoes\/rastreio\/meus\/p9\/(indicacao|parceria)$/,
        );
        if (match) {
          const key = match[1];
          if (method === 'PUT') {
            const body = route.request().postDataJSON();
            calls.push([method, key, body]);
            state[key] = saved(body, state[key]);
          }
          if (method === 'DELETE') {
            calls.push([method, key, url.search]);
            state[key] = none;
          }
          return route.fulfill({ json: { data: state[key] } });
        }
        return route.fulfill({ status: 404, json: { message: path } });
      });
      await page.goto(`${server.url.href}?mode=participant`);
      await page.getByRole('button', { name: 'Pixel', exact: true }).click();
      await page.getByText('Meu pixel como afiliado').waitFor();
      await page.getByText('Meu pixel como coprodutor').waitFor();
      expect(await page.getByLabel('ID do pixel').count()).toBe(2);
      expect(await page.getByText('Pixel da plataforma').count()).toBe(0);
      await page.getByLabel('ID do pixel').nth(1).fill('777777');
      await page.getByLabel('Token da API de Conversões').nth(1).fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).nth(1).click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(calls).toEqual([
        [
          'PUT',
          'parceria',
          { version: 0, pixelId: '777777', capiToken: TOKEN },
        ],
      ]);
      expect(await page.content()).not.toContain(TOKEN);
      if (process.env.PIXELS_SCREENSHOT_CSS)
        await page.screenshot({
          path: `/tmp/pixels-participant-${viewport.width}.png`,
          fullPage: true,
        });
      await page.getByRole('button', { name: 'Remover pixel' }).click();
      await page
        .getByRole('button', { name: 'Confirmar remover pixel' })
        .click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel removido'),
      );
      expect(calls[1]).toEqual(['DELETE', 'parceria', '?version=1']);
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 180000);

test('offer participation entry lists only own offers (also offer-only coproducer) and opens the participant dialog', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      const state = { indicacao: none, parceria: none };
      const calls = [];
      const offers = [
        { offerId: 'o7', name: 'Curso avançado', roles: ['affiliate'] },
        { offerId: 'o8', name: 'Mentoria', roles: ['coproducer'] },
      ];
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        const method = route.request().method();
        const path = url.pathname.replace('/api', '');
        if (path === '/auth/me') return route.fulfill({ json: me });
        if (path === '/comissoes/rastreio/meus/ofertas')
          return route.fulfill({ json: { data: { offers } } });
        if (path === '/comissoes/rastreio/meus/ofertas/o8')
          return route.fulfill({
            json: {
              data: {
                offerId: 'o8',
                affiliate: null,
                coproducer: { pixel: state.parceria },
              },
            },
          });
        const match = path.match(
          /^\/comissoes\/rastreio\/meus\/ofertas\/o8\/parceria$/,
        );
        if (match) {
          if (method === 'PUT') {
            const body = route.request().postDataJSON();
            calls.push([method, body]);
            state.parceria = saved(body, state.parceria);
          }
          return route.fulfill({ json: { data: state.parceria } });
        }
        return route.fulfill({ status: 404, json: { message: path } });
      });
      await page.goto(`${server.url.href}?mode=offers`);
      await page.getByText('Ofertas em que participo').first().waitFor();
      await page.getByText('Curso avançado').waitFor();
      await page.getByText('Mentoria').waitFor();
      expect(await page.getByText('Afiliado', { exact: true }).count()).toBe(1);
      expect(await page.getByText('Coprodutor', { exact: true }).count()).toBe(
        1,
      );
      if (process.env.PIXELS_SCREENSHOT_CSS)
        await page.screenshot({
          path: `/tmp/pixels-offers-list-${viewport.width}.png`,
          fullPage: true,
        });
      // the offer-only coproducer opens only their own pixel, never the owner level
      await page
        .getByRole('button', { name: 'Pixel', exact: true })
        .nth(1)
        .click();
      await page.getByText('Meu pixel como coprodutor').waitFor();
      expect(await page.getByText('Meu pixel como afiliado').count()).toBe(0);
      expect(
        await page.getByRole('heading', { name: 'Pixel da oferta' }).count(),
      ).toBe(0);
      await page.getByLabel('ID do pixel').fill('555555');
      await page.getByLabel('Token da API de Conversões').fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(calls).toEqual([
        ['PUT', { version: 0, pixelId: '555555', capiToken: TOKEN }],
      ]);
      expect(await page.content()).not.toContain(TOKEN);
      if (process.env.PIXELS_SCREENSHOT_CSS)
        await page.screenshot({
          path: `/tmp/pixels-offers-dialog-${viewport.width}.png`,
          fullPage: true,
        });
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 180000);

test('offer participation entry renders nothing without participations', async () => {
  const { server, browser } = await serve();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(30000);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1') return route.abort();
      if (!url.pathname.startsWith('/api')) return route.continue();
      const path = url.pathname.replace('/api', '');
      if (path === '/auth/me') return route.fulfill({ json: me });
      if (path === '/comissoes/rastreio/meus/ofertas')
        return route.fulfill({ json: { data: { offers: [] } } });
      return route.fulfill({ status: 404, json: { message: path } });
    });
    await page.goto(`${server.url.href}?mode=offers`);
    await page.waitForResponse((r) => r.url().endsWith('/meus/ofertas'));
    await page.waitForTimeout(300);
    expect(await page.getByText('Ofertas em que participo').count()).toBe(0);
    await page.close();
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 60000);
