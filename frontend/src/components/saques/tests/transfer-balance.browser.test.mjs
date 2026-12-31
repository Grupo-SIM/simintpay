import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';
import { compiledCss } from '../../tests/compiled-css.mjs';

test('transferring balance revalidates the cached current-user wallet', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/transfer-browser-entry.tsx'],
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
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    page.on('pageerror', (error) => console.error(error.message));
    let transferred = false;
    const available = () => (transferred ? 350 : 500);
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me')
        return route.fulfill({
          json: {
            data: {
              id: 'client',
              isAdmin: false,
              cpf: '12345678900',
              wallet: {
                balance: available(),
                lockedBalance: 0,
                availableBalance: available(),
                netBalance: available(),
              },
            },
          },
        });
      if (path === '/api/saques/resumo')
        return route.fulfill({
          json: {
            data: {
              availableBalance: available(),
              config: { minValor: 100, taxaFixa: 3.5 },
            },
          },
        });
      if (path === '/api/transferencias/destinatario')
        return route.fulfill({ json: { data: { nome: 'Maria S***' } } });
      if (
        path === '/api/transferencias' &&
        route.request().method() === 'POST'
      ) {
        transferred = true;
        return route.fulfill({
          status: 201,
          json: {
            data: {
              id: 'transfer',
              valor: 150,
              taxa: 0,
              destinatario: 'Maria Silva',
              saldoDisponivel: 350,
            },
            message: 'Transferência realizada com sucesso',
          },
        });
      }
      return route.fulfill({ status: 500, json: { message: path } });
    });

    await page.goto(`http://127.0.0.1:${server.port}`);
    const cachedBalance = page.getByTestId('current-user-balance');
    await cachedBalance.getByText('R$ 500,00', { exact: true }).waitFor();
    await page
      .getByPlaceholder('email@exemplo.com ou 000.000.000-00')
      .fill('maria@example.com');
    await page.getByRole('button', { name: 'Verificar conta' }).click();
    await page.getByText('Maria S***').first().waitFor();
    await page.getByPlaceholder('0,00').fill('15000');
    await page.getByRole('button', { name: 'Transferir', exact: true }).click();
    await page.getByText(/Transferência realizada/).waitFor();

    // The cached wallet used by /saques and /painel follows the transfer without reload.
    await cachedBalance
      .getByText('R$ 350,00', { exact: true })
      .waitFor({ timeout: 5000 });
    await page
      .getByText('Saldo disponível', { exact: true })
      .locator('..')
      .getByText('R$ 350,00', { exact: true })
      .waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 120000);
