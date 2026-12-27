import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';

test('admin edits additive totals, effective merchant fee and coverage', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/financial-policy-browser-entry.tsx'],
    target: 'browser',
    define: {
      'process.env.NEXT_PUBLIC_API_BASE_URL': '"/api"',
      'process.env.NEXT_PUBLIC_CHECKOUT_BASE_URL': 'undefined',
      'process.env.NEXT_PUBLIC_CLIENT_MIN_AMOUNT': '"14.99"',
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
          : '<div id="root"></div><script src="/app.js"></script>',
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
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage();
    const totals = (order, product = [0, 0]) => ({
      order: { percentageValue: order[0], fixedValue: order[1] },
      product: { percentageValue: product[0], fixedValue: product[1] },
    });
    const view = (effective) => ({ effective, revision: '1' });
    const key = 'DOM/CREDIT_CARD/ONLINE/1';
    const lane = {
      active: true,
      contract: {
        fixedCents: 50,
        ratePpm: 20000,
        cashbackCents: 0,
        interestPpm: 0,
        base: 'ORIGINAL',
        reference: '',
      },
      sim: { fixedCents: 0, ratePpm: 10000, interestPpm: 0 },
    };
    const configuration = {
      version: '1:1',
      feeMode: 'BOTH',
      disabledLanes: [],
      keys: [key],
      owner: {},
      ownerOverrides: {},
      globalOwner: {},
      laneOverrides: { [key]: lane },
      interestFree: false,
      sources: {},
      additiveFees: view(totals([50, 0])),
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      if (request.url().endsWith('/platforms/acquirers'))
        return route.fulfill({
          json: { data: [{ code: 'DOM', name: 'DOM Pagamentos' }] },
        });
      if (request.method() === 'GET')
        return route.fulfill({ json: { data: configuration } });
      // R$ 100: 2% + R$ 0,50 of acquirer and 1% of SimIntPay on the seller, 0,5% of additives on the buyer.
      return route.fulfill({
        json: {
          data: request.postDataJSON().installments.map((installments) => ({
            installments,
            result: {
              installments,
              originalCents: 10000,
              buyerAdditionCents: 50,
              buyerInterestCents: 0,
              buyerTotalCents: 10050,
              contractedCostCents: 350,
              netCents: 9650,
              differenceCents: -350,
              interestRatePpm: 0,
              buyerInterestRatePpm: 0,
              acquirerCostCents: 250,
              simAdditionCents: 100,
              simMarginCents: 150,
            },
          })),
        },
      });
    });
    await page.goto(`http://127.0.0.1:${server.port}/?admin`);
    await page.getByText('Taxas do comprador', { exact: true }).waitFor();
    const card = page.getByRole('article', {
      name: 'Crédito 1x',
      exact: true,
    });
    await page.waitForFunction(
      () =>
        document.querySelectorAll('article').length === 15 &&
        document.querySelectorAll('[aria-label="Calculando"]').length === 0,
    );
    // The buyer total has the additives; the effective rate has only what the seller pays.
    expect(await card.innerText()).toMatch(/Cliente paga\s+R\$\s*100,50/);
    expect(await card.innerText()).toMatch(/Taxa efetiva\s+3,50%/);
    // The seller keeps the SimIntPay fee; additives are shown apart, on the buyer.
    const details = page
      .getByRole('heading', { name: 'Detalhes — Crédito 1x', exact: true })
      .locator('xpath=../..');
    const openDetails = async () => {
      await card.getByRole('button', { name: 'Detalhes', exact: true }).click();
      await details.getByText('Somado ao custo da adquirente').waitFor();
    };
    const closeDetails = async () => {
      await page.keyboard.press('Escape');
      await details.waitFor({ state: 'detached' });
    };
    await openDetails();
    expect(await details.innerText()).toMatch(
      /Adicional do lojista\s*1% \+ R\$\s*0,00/,
    );
    expect(await details.innerText()).toMatch(
      /Taxas aditivas do comprador\s*0,5% \+ R\$\s*0,00/,
    );
    await closeDetails();
    expect(await page.getByRole('alert').count()).toBe(0);
    const body = await page.locator('body').innerText();
    expect(body).not.toContain('Gerenciadas no SIM Delivery');
    expect(body).not.toContain('Definidas na SimIntPay');
    expect(
      await page
        .getByRole('button', { name: 'Restaurar total do Delivery' })
        .count(),
    ).toBe(0);
    // Editing changes actual generic totals, with no origin or restore affordance.
    await page.getByLabel('Percentual (%)').first().fill('1,5');
    await page.getByLabel('Valor fixo (R$)').first().fill('1,00');
    await openDetails();
    expect(await details.innerText()).toMatch(
      /Adicional do lojista\s*1% \+ R\$\s*0,00/,
    );
    expect(await details.innerText()).toMatch(
      /Taxas aditivas do comprador\s*1,5% \+ R\$\s*1,00/,
    );
    await closeDetails();
    expect(
      await page
        .getByRole('button', { name: 'Restaurar total do Delivery' })
        .count(),
    ).toBe(0);
    await page.screenshot({
      path: '/tmp/simintpay-generic-additive-fees.png',
      fullPage: true,
    });
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 120000);
