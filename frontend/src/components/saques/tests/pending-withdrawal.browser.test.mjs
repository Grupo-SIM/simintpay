import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';
import { compiledCss } from '../../tests/compiled-css.mjs';

test('requesting a withdrawal shows the net amount in the confirmation and pending notice', async () => {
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
  const css = await compiledCss();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const isScript = new URL(request.url).pathname === '/app.js';
      return new Response(
        isScript
          ? script
          : `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root" style="padding:24px"></div><script src="/app.js"></script>`,
        {
          headers: {
            'Content-Type': isScript
              ? 'text/javascript'
              : 'text/html; charset=utf-8',
          },
        },
      );
    },
  });
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ['--no-sandbox'],
  });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on('pageerror', (error) => console.error(error.message));
      let requested;
      let decided = false;
      await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        const pending = Boolean(requested) && !decided;
        const locked = pending ? 150 : 0;
        const balance = decided ? 350 : 500;
        const available = decided ? 350 : pending ? 350 : 500;
        if (path === '/api/auth/me')
          return route.fulfill({
            json: {
              data: {
                id: 'client',
                isAdmin: false,
                cpf: '12345678900',
                wallet: {
                  balance,
                  lockedBalance: locked,
                  availableBalance: available,
                  netBalance: available,
                },
              },
            },
          });
        if (path === '/api/saques/resumo')
          return route.fulfill({
            json: {
              data: {
                availableBalance: available,
                config: { minValor: 100, taxaFixa: 3.5 },
              },
            },
          });
        if (path === '/api/saques/verificar-pendente')
          return route.fulfill({
            json: {
              data: {
                temPendente: pending,
                saquePendente: pending
                  ? {
                      id: 'withdrawal',
                      valor: 150,
                      valorBruto: 150,
                      valorLiquido: 146.5,
                      taxa: 3.5,
                      criadoEm: '2026-01-10T12:00:00.000Z',
                    }
                  : null,
              },
            },
          });
        if (path === '/api/saques' && route.request().method() === 'POST') {
          requested = route.request().postDataJSON();
          return route.fulfill({
            status: 201,
            json: {
              data: {
                id: 'withdrawal',
                valor: 150,
                valorBruto: 150,
                taxa: 3.5,
                status: 'PENDENTE',
              },
              message: 'Saque solicitado com sucesso',
            },
          });
        }
        if (path === '/api/saques')
          return route.fulfill({
            json: { data: [], page: 1, pageSize: 10, total: 0 },
          });
        return route.fulfill({ status: 500, json: { message: path } });
      });

      await page.clock.install({ time: new Date('2026-01-10T12:00:00Z') });
      await page.goto(`http://127.0.0.1:${server.port}`);
      const card = (label) =>
        page.getByText(label, { exact: true }).locator('..');
      await card('Saldo disponível').getByText('R$ 500,00').waitFor();
      await page.getByRole('button', { name: 'Solicitar saque' }).click();
      await page.getByText('Saldo disponível: R$ 500,00').waitFor();
      await page.getByPlaceholder('0,00').fill('15000');
      await page
        .getByRole('button', { name: 'Solicitar', exact: true })
        .click();

      const toast = page.getByText(/Seu saque de .* foi enviado/);
      await toast.waitFor();
      expect(await toast.textContent()).toMatch(/R\$\s146,50/);
      const notice = page.getByText(/Saque em análise —/);
      await notice.waitFor();
      expect(await notice.textContent()).toMatch(/R\$\s146,50/);
      expect(requested.valor).toBe(150);
      // The balance cards must drop without reloading the page.
      await card('Saldo disponível')
        .getByText('R$ 350,00')
        .waitFor({ timeout: 5000 });
      await card('Saldo em processamento')
        .getByText('R$ 150,00')
        .waitFor({ timeout: 5000 });
      if (process.env.SAQUES_SCREENSHOT_DIR)
        await page.screenshot({
          path: `${process.env.SAQUES_SCREENSHOT_DIR}/saques-${width}.png`,
        });

      // Admin decides: the open screen notices on its own and revalidates the wallet.
      decided = true;
      await page.clock.fastForward(90_000);
      await card('Saldo em processamento')
        .getByText('R$ 0,00')
        .waitFor({ timeout: 5000 });
      await card('Saldo disponível')
        .getByText('R$ 350,00')
        .waitFor({ timeout: 5000 });
      await page
        .getByText(/Saque em análise —/)
        .waitFor({ state: 'detached', timeout: 5000 });
      await page.close();
    }
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 120000);
