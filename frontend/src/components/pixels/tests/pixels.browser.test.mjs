import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';
import { compiledCss } from '../../tests/compiled-css.mjs';

// Layout assertions need the real stylesheet; still dialogs keep the measured boxes stable.
const stylesheet = compiledCss().then(
  (css) =>
    `${css}*,*::before,*::after{animation:none!important;transition:none!important}`,
);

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
    : await stylesheet;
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
    executablePath: chromiumPath(),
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

const tracking = {
  version: 0,
  events: ['PageView', 'AddPaymentInfo', 'Purchase'],
  consentMode: 'granted-only',
};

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
        if (path.endsWith('/checkout/entregas'))
          return route.fulfill({ json: { data: { events: [] } } });
        if (path === '/comissoes/rastreio/plataformas/p1/checkout')
          return route.fulfill({ json: { data: tracking } });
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
      const pixelSection = page.getByRole('region', {
        name: 'Pixel',
        exact: true,
      });
      expect(await pixelSection.getByRole('switch').count()).toBe(0);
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
      // the toast comes before the reread of the pixel ends
      await page.waitForFunction(
        () => document.querySelector('[name=meta-pixel-id]')?.value === '',
      );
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
          // the role listing already carries each pixel: no per-form read
          if (method === 'GET') calls.push([method, key]);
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
      expect(calls).toEqual([]);
      expect(await page.getByText('Pixel da plataforma').count()).toBe(0);
      await page.getByLabel('ID do pixel').nth(1).fill('777777');
      await page.getByLabel('Token da API de Conversões').nth(1).fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).nth(1).click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(calls.filter(([method]) => method !== 'GET')).toEqual([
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
      expect(calls.filter(([method]) => method !== 'GET')[1]).toEqual([
        'DELETE',
        'parceria',
        '?version=1',
      ]);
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
          if (method === 'GET') calls.push([method]);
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
      expect(calls).toEqual([]);
      expect(
        await page.getByRole('heading', { name: 'Pixel da oferta' }).count(),
      ).toBe(0);
      await page.getByLabel('ID do pixel').fill('555555');
      await page.getByLabel('Token da API de Conversões').fill(TOKEN);
      await page.getByRole('button', { name: 'Salvar pixel' }).click();
      await page.waitForFunction(() =>
        document.body.innerText.includes('Pixel salvo'),
      );
      expect(calls.filter(([method]) => method !== 'GET')).toEqual([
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

/** Referência opaca igual à do servidor: SHA-256 base64url de `pessoa:<e-mail>`. */
const refOf = (email) =>
  new Bun.CryptoHasher('sha256').update(`pessoa:${email}`).digest('base64url');

test('owner sees a pixel indicator per listed person and configures their pixel from the participations modal', async () => {
  const { server, browser } = await serve();
  try {
    for (const product of ['plataformas', 'ofertas'])
      for (const viewport of [
        { width: 1280, height: 900 },
        { width: 390, height: 844 },
      ]) {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(30000);
        const segment = product;
        const ana = refOf('ana@local.test');
        const bruno = refOf('bruno@local.test');
        const state = {
          [`${ana}/indicacao`]: {
            ...none,
            version: 2,
            pixelId: '31313',
            configured: true,
            tokenHint: '••••1111',
          },
        };
        const calls = [];
        let reads = 0;
        const stateOf = (key) => state[key] ?? none;
        const people = () =>
          [
            ['indicacao', ana, 'affiliate'],
            ['parceria', ana, 'coproducer'],
            ['indicacao', bruno, 'affiliate'],
          ].map(([papel, ref, role]) => {
            const p = stateOf(`${ref}/${papel}`);
            return {
              ref,
              role,
              configured: p.configured,
              pixelId: p.pixelId,
              tokenHint: p.tokenHint,
              version: p.version,
            };
          });
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.hostname !== '127.0.0.1') return route.abort();
          if (!url.pathname.startsWith('/api')) return route.continue();
          const method = route.request().method();
          const path = url.pathname.replace('/api', '');
          if (path === '/auth/me') return route.fulfill({ json: me });
          if (path.startsWith('/coproducao/'))
            return route.fulfill({
              json: {
                data: {
                  mode: product === 'ofertas' ? 'OWN' : undefined,
                  basis: 'NET',
                  version: 1,
                  participants: [
                    {
                      email: 'ana@local.test',
                      name: 'Ana',
                      percentageBps: 1000,
                    },
                  ],
                },
              },
            });
          if (/^\/comissoes\/(plataformas|ofertas)\/p1$/.test(path))
            return route.fulfill({
              json: {
                data: {
                  version: 1,
                  defaultPercentageBps: null,
                  commissionOnRenewals: product === 'ofertas' ? null : true,
                  affiliates: [
                    {
                      email: 'ana@local.test',
                      name: 'Ana',
                      code: 'ANA123',
                      percentageBps: 500,
                    },
                    {
                      email: 'bruno@local.test',
                      name: 'Bruno',
                      code: 'BRU456',
                      percentageBps: 300,
                    },
                  ],
                },
              },
            });
          if (path === `/comissoes/rastreio/${segment}/p1/pessoas`)
            return route.fulfill({ json: { data: { people: people() } } });
          const match = path.match(
            new RegExp(
              `^/comissoes/rastreio/${segment}/p1/pessoas/([A-Za-z0-9_-]{43})/(indicacao|parceria)$`,
            ),
          );
          if (match) {
            const key = `${match[1]}/${match[2]}`;
            if (method === 'GET') reads += 1;
            if (method === 'PUT') {
              const body = route.request().postDataJSON();
              calls.push(['PUT', key, body]);
              if (body.version !== stateOf(key).version)
                return route.fulfill({
                  status: 409,
                  json: {
                    message:
                      'Pixel alterado por outra sessão. Recarregue antes de salvar.',
                  },
                });
              state[key] = saved(body, stateOf(key));
            }
            if (method === 'DELETE') {
              calls.push(['DELETE', key, url.search]);
              state[key] = none;
            }
            return route.fulfill({ json: { data: stateOf(key) } });
          }
          return route.fulfill({ status: 404, json: { message: path } });
        });
        await page.goto(`${server.url.href}?mode=people&product=${product}`);
        await page
          .getByRole('button', { name: 'Participações', exact: true })
          .click();
        await page.getByText('Bruno', { exact: true }).waitFor();
        await page
          .getByRole('img', { name: 'Pixel Meta configurado' })
          .waitFor();
        // Ana (affiliate with pixel) is configured, Bruno has none; indicator sits left of the name
        const rowOf = (name) =>
          page.getByRole('listitem').filter({ hasText: name }).first();
        expect(
          await rowOf('Ana')
            .getByRole('img', { name: 'Pixel Meta configurado' })
            .count(),
        ).toBe(1);
        expect(
          await rowOf('Bruno')
            .getByRole('img', { name: 'Sem pixel Meta' })
            .count(),
        ).toBe(1);
        const iconBox = await rowOf('Bruno')
          .getByRole('img', { name: 'Sem pixel Meta' })
          .boundingBox();
        const nameBox = await rowOf('Bruno')
          .getByText('Bruno', { exact: true })
          .boundingBox();
        expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(nameBox.x);
        // no horizontal overflow at the viewport width
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        if (process.env.PIXELS_SCREENSHOT_CSS) await page.waitForTimeout(600);
        await page.screenshot({
          path: `/tmp/pixels-people-${product}-${viewport.width}.png`,
        });
        // Bruno: configure from the row; token is a password field and never read back
        await page.getByRole('button', { name: 'Pixel Meta de Bruno' }).click();
        await page.getByText('Pixel como afiliado').waitFor();
        await page.getByLabel('ID do pixel').first().waitFor();
        expect(await page.getByLabel('ID do pixel').count()).toBe(1);
        expect(
          await page
            .getByLabel('Token da API de Conversões')
            .getAttribute('type'),
        ).toBe('password');
        await page.getByLabel('ID do pixel').fill('424242');
        await page.getByLabel('Token da API de Conversões').fill(TOKEN);
        await page.getByRole('button', { name: 'Salvar pixel' }).click();
        await page.waitForFunction(() =>
          document.body.innerText.includes('Pixel salvo'),
        );
        expect(calls).toEqual([
          [
            'PUT',
            `${bruno}/indicacao`,
            { version: 0, pixelId: '424242', capiToken: TOKEN },
          ],
        ]);
        expect(await page.content()).not.toContain(TOKEN);
        expect(await page.locator('input[type=password]').inputValue()).toBe(
          '',
        );
        if (process.env.PIXELS_SCREENSHOT_CSS) await page.waitForTimeout(600);
        await page.screenshot({
          path: `/tmp/pixels-person-dialog-${product}-${viewport.width}.png`,
        });
        // blank token keeps the stored one; a stale version is a 409 message
        await page.getByLabel('ID do pixel').fill('424243');
        await page.getByRole('button', { name: 'Salvar pixel' }).click();
        // initial read + one refetch per save: wait for the second refetch to settle the form
        while (reads < 3) await page.waitForTimeout(50);
        await page.waitForFunction(
          () =>
            document.querySelector('input[name=meta-pixel-id]').value ===
              '424243' && !document.body.innerText.includes('Salvando...'),
        );
        expect(calls[1]).toEqual([
          'PUT',
          `${bruno}/indicacao`,
          { version: 1, pixelId: '424243', capiToken: '' },
        ]);
        state[`${bruno}/indicacao`] = {
          ...state[`${bruno}/indicacao`],
          version: 7,
        };
        await page.getByLabel('ID do pixel').fill('424244');
        await page
          .getByLabel('Token da API de Conversões')
          .fill('EAAB-novo-token-0000');
        await page.getByRole('button', { name: 'Salvar pixel' }).click();
        await page
          .getByRole('alert')
          .filter({ hasText: 'alterado por outra sessão' })
          .waitFor();
        await page.getByRole('button', { name: 'Recarregar' }).click();
        // remove needs confirmation and sends the seen version
        await page.getByRole('button', { name: 'Remover pixel' }).click();
        await page
          .getByRole('button', { name: 'Confirmar remover pixel' })
          .click();
        await page.waitForFunction(() =>
          document.body.innerText.includes('Pixel removido'),
        );
        expect(calls.at(-1)).toEqual([
          'DELETE',
          `${bruno}/indicacao`,
          '?version=7',
        ]);
        // closing the pixel dialog refreshes the indicators: Bruno is back to "no pixel"
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Pixel Meta de Ana' }).waitFor();
        await rowOf('Bruno')
          .getByRole('img', { name: 'Sem pixel Meta' })
          .waitFor();
        expect(
          await rowOf('Bruno')
            .getByRole('img', { name: 'Sem pixel Meta' })
            .count(),
        ).toBe(1);
        // Ana is both affiliate and coproducer: one dialog with both sections
        await page.getByRole('button', { name: 'Pixel Meta de Ana' }).click();
        await page.getByText('Pixel como afiliado').waitFor();
        await page.getByText('Pixel como coprodutor').waitFor();
        await page.getByLabel('ID do pixel').nth(1).waitFor();
        expect(await page.getByLabel('ID do pixel').count()).toBe(2);
        expect(await page.getByLabel('ID do pixel').first().inputValue()).toBe(
          '31313',
        );
        await page.close();
      }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 240000);

test('platform owner picks checkout events and consent (no off switch), sees deliveries', async () => {
  const { server, browser } = await serve();
  try {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(30000);
      let config = tracking;
      const puts = [];
      const delivery = (id, over) => ({
        id,
        eventName: 'Purchase',
        level: 'affiliate',
        pixelId: '123456789012345',
        status: 'delivered',
        attempts: 1,
        lastError: null,
        eventAt: stamp,
        ...over,
      });
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== '127.0.0.1') return route.abort();
        if (!url.pathname.startsWith('/api')) return route.continue();
        const path = url.pathname.replace('/api', '');
        if (path === '/auth/me') return route.fulfill({ json: me });
        if (path === '/comissoes/rastreio/plataformas/p1')
          return route.fulfill({ json: { data: none } });
        if (path.endsWith('/checkout/entregas'))
          return route.fulfill({
            json: {
              data: {
                events: [
                  delivery('2', {}),
                  delivery('1', {
                    eventName: 'PixGerado',
                    status: 'pending',
                    lastError: 'Meta HTTP 400 (código 190)',
                  }),
                ],
              },
            },
          });
        if (path.endsWith('/p1/checkout')) {
          if (route.request().method() === 'PUT') {
            const body = route.request().postDataJSON();
            puts.push(body);
            config = { ...body, version: body.version + 1 };
          }
          return route.fulfill({ json: { data: config } });
        }
        return route.fulfill({ status: 404, json: { message: path } });
      });
      await page.goto(server.url.href);
      await page.getByRole('button', { name: 'Pixel', exact: true }).click();
      const save = page.getByRole('button', { name: 'Salvar rastreio' });
      await save.waitFor();
      expect(await save.isDisabled()).toBe(true);
      expect(await page.getByRole('switch').count()).toBe(10);
      await page.getByRole('switch', { name: 'PIX gerado' }).click();
      await page.getByRole('switch', { name: 'Abriu o checkout' }).click();
      await page.getByRole('radio', { name: 'Salvo se recusado' }).check();
      await save.click();
      await page.getByText('Entregue', { exact: true }).waitFor();
      await page.getByText('Tentando de novo').waitFor();
      expect(puts).toEqual([
        {
          version: 0,
          events: ['AddPaymentInfo', 'Purchase', 'PixGerado'],
          consentMode: 'unless-rejected',
        },
      ]);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);
      if (process.env.PIXELS_SCREENSHOT_CSS) {
        await page.getByText('Entregas recentes').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `/tmp/tracking-panel-${viewport.width}.png`,
        });
      }
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 120000);
