import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';

test('incremental simulation, stale responses, isolated error, discard and save', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/financial-policy-browser-entry.tsx'],
    target: 'browser',
    define: {
      'process.env': '{}',
      'process.env.NEXT_PUBLIC_API_BASE_URL': '"/api"',
      'process.env.NEXT_PUBLIC_CHECKOUT_BASE_URL': 'undefined',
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
    const configuration = {
      version: '1:1',
      keys: Array.from(
        { length: 12 },
        (_, i) => `DOM/CREDIT_CARD/ONLINE/${i + 1}`,
      ),
      owner: {},
      ownerOverrides: {},
      globalOwner: {},
      interestFree: false,
      sources: {},
    };
    const requests = [];
    let failThird = false,
      saved = false;
    await page.route('**/api/**', async (route) => {
      if (route.request().url().endsWith('/platforms/acquirers'))
        return route.fulfill({
          json: { data: [{ code: 'DOM', name: 'DOM Pagamentos' }] },
        });
      if (route.request().method() === 'GET')
        return route.fulfill({ json: { data: configuration } });
      const body = route.request().postDataJSON();
      if (route.request().method() === 'PATCH') {
        Object.assign(configuration, {
          version: '1:2',
          owner: body.owner,
          ownerOverrides: body.owner,
          interestFree: body.interestFree,
        });
        saved = true;
        return route.fulfill({ json: { data: configuration } });
      }
      requests.push(body);
      const rate =
        body.draft.owner?.['DOM/CREDIT_CARD/ONLINE/2']?.passInterestPpm ?? 0;
      if (rate === 50000)
        await new Promise((resolve) => setTimeout(resolve, 1100));
      const data = body.installments.map((n) => {
        if (body.method === 'CREDIT_CARD' && n === 3 && failThird)
          return { installments: n, error: 'Falha isolada' };
        const rule = body.draft.owner?.[`DOM/${body.method}/ONLINE/${n}`];
        const additional = body.draft.interestFree
          ? 0
          : Math.round(
              (body.amountCents * (rule?.passInterestPpm ?? 1_000_000)) /
                1_000_000,
            );
        return {
          installments: n,
          result: {
            installments: n,
            originalCents: body.amountCents,
            buyerAdditionCents: 0,
            buyerInterestCents: additional,
            buyerTotalCents: body.amountCents + additional,
            processingCostCents: 1000,
            interestCostCents: body.amountCents,
            interestRatePpm: 1_000_000,
            buyerInterestRatePpm: body.draft.interestFree
              ? 0
              : (rule?.passInterestPpm ?? 1_000_000),
            contractedCostCents: 1000,
            netCents: body.amountCents + additional - 1000,
            differenceCents: -1000,
          },
        };
      });
      return route.fulfill({ json: { data, version: configuration.version } });
    });
    const installment = (n) =>
      page.getByRole('article', { name: `Crédito ${n}x`, exact: true });
    const lastCreditRequest = () =>
      requests.findLast((request) => request.method === 'CREDIT_CARD');
    const line = (card, label) =>
      card
        .locator('dl > div')
        .filter({ has: page.getByText(label, { exact: true }) })
        .locator('dd');
    const tile = (card, label) =>
      card.getByText(label, { exact: true }).locator('xpath=..');
    await page.goto(`http://127.0.0.1:${server.port}`);
    await page.waitForFunction(
      () =>
        document.querySelectorAll('article').length === 15 &&
        document.querySelectorAll('[aria-label="Calculando"]').length === 0,
    );
    expect(
      await page.getByText('Adquirente contratada', { exact: true }).count(),
    ).toBe(0);
    expect(
      await page
        .getByRole('button', {
          name: 'Herdar opção global de parcelamento sem juros',
        })
        .count(),
    ).toBe(0);
    expect(await page.getByText('Maquineta', { exact: true }).count()).toBe(1);
    expect(await page.getByRole('table').count()).toBe(0);
    expect(await installment(1).count()).toBe(1);
    // One request per payment method, all on the contracted acquirer.
    expect(requests.every((request) => request.acquirer === 'DOM')).toBe(true);
    expect(
      Object.fromEntries(
        requests.map((request) => [request.method, request.installments]),
      ),
    ).toEqual({
      PIX: [1],
      DEBIT_CARD: [1],
      BOLETO: [1],
      CREDIT_CARD: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    expect(requests).toHaveLength(4);
    const firstCard = installment(1);
    // R$ 100 with 100% of interest passed on and R$ 10 of SimIntPay costs.
    expect(await line(firstCard, 'Valor base').innerText()).toMatch(
      /^R\$\s*100,00$/,
    );
    expect(await line(firstCard, 'Custos SimIntPay').innerText()).toMatch(
      /^- R\$\s*10,00$/,
    );
    expect(await line(firstCard, 'Juros do cliente').innerText()).toMatch(
      /^R\$\s*100,00$/,
    );
    expect(await tile(firstCard, 'Cliente paga').innerText()).toMatch(
      /R\$\s*200,00$/,
    );
    expect(await tile(firstCard, 'Lucro bruto').innerText()).toMatch(
      /R\$\s*190,00$/,
    );
    expect(await tile(firstCard, 'Taxa efetiva').innerText()).toMatch(
      /\s10,00%$/,
    );
    expect(
      await firstCard.locator('input[name$="-passInterestPpm"]').inputValue(),
    ).toBe('100');
    expect(
      await firstCard.getByText('Repassar juros (%)', { exact: true }).count(),
    ).toBe(1);
    const rate2 = page.locator(
      'input[name="DOM/CREDIT_CARD/ONLINE/2-passInterestPpm"]',
    );
    const firstEdit = page.waitForRequest((request) =>
      request.url().includes('/simulation'),
    );
    await rate2.fill('5');
    const editedRequest = await firstEdit;
    expect(editedRequest.postDataJSON().installments).toEqual([2]);
    expect(
      await installment(1).locator('[aria-label="Calculando"]').count(),
    ).toBe(0);
    const secondEdit = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().draft.owner[
          'DOM/CREDIT_CARD/ONLINE/2'
        ]?.passInterestPpm === 70000,
    );
    await rate2.fill('7');
    await secondEdit;
    await page.waitForTimeout(100);
    expect(await installment(2).innerText()).toContain('107,00');
    const profit2 = tile(installment(2), 'Lucro bruto');
    expect(await profit2.innerText()).toMatch(/R\$\s*97,00$/);
    // The slower answer for 5% arrives now and must not replace the 7% one.
    await page.waitForTimeout(1300);
    expect(await profit2.innerText()).toMatch(/R\$\s*97,00$/);
    expect(await installment(2).innerText()).toContain('107,00');
    await rate2.fill('');
    await page
      .getByRole('alert')
      .filter({ hasText: 'Resultados anteriores mantidos' })
      .waitFor();
    expect(await installment(1).innerText()).toContain('200,00');
    await rate2.fill('7');
    await page
      .getByRole('alert')
      .filter({ hasText: 'Resultados anteriores mantidos' })
      .waitFor({ state: 'hidden' });
    failThird = true;
    await page
      .locator('input[name="DOM/CREDIT_CARD/ONLINE/3-passInterestPpm"]')
      .fill('2');
    await page
      .getByRole('alert')
      .filter({ hasText: 'Falha isolada' })
      .waitFor();
    expect(await page.getByText('Falha isolada', { exact: true }).count()).toBe(
      1,
    );
    expect(await installment(1).innerText()).toContain('200,00');
    failThird = false;
    const retryResponse = page.waitForResponse((response) =>
      response.url().includes('/simulation'),
    );
    await page
      .getByRole('button', { name: 'Tentar novamente', exact: true })
      .click();
    await retryResponse;
    expect(requests.at(-1).installments).toEqual([3]);
    await page.getByRole('button', { name: 'Descartar', exact: true }).click();
    expect(await rate2.inputValue()).toBe('100');
    const savedSimulation = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().draft.owner[
          'DOM/CREDIT_CARD/ONLINE/2'
        ]?.passInterestPpm === 30000,
    );
    await rate2.fill('3');
    await savedSimulation;
    const savedResponse = page.waitForResponse(
      (response) => response.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await savedResponse;
    await page.getByText('Configuração salva', { exact: true }).waitFor();
    expect(saved).toBe(true);
    expect(
      configuration.ownerOverrides['DOM/CREDIT_CARD/ONLINE/2'].passInterestPpm,
    ).toBe(30000);
    const count = requests.length;
    const changedAmount = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().method === 'CREDIT_CARD' &&
        response.request().postDataJSON().amountCents === 20000,
      { timeout: 15000 },
    );
    await page.locator('input[name="simulation-amount"]').fill('20000');
    await changedAmount;
    expect(requests.length).toBeGreaterThan(count);
    expect(lastCreditRequest().installments).toHaveLength(12);
    expect(lastCreditRequest().amountCents).toBe(20000);
    expect(await page.locator('input[name$="-fixedCents"]').count()).toBe(0);
    expect(await page.locator('input[name$="-ratePpm"]').count()).toBe(0);
    expect(
      await page.getByText('Quem paga as taxas?', { exact: false }).count(),
    ).toBe(0);
    expect(
      await page
        .getByText(/Custos SimIntPay são descontados do seu recebimento/)
        .count(),
    ).toBe(0);
    const beforeInvalid = requests.length;
    await rate2.fill('101');
    await page
      .getByRole('alert')
      .filter({ hasText: 'Resultados anteriores mantidos' })
      .waitFor();
    expect(
      await page
        .getByRole('button', { name: 'Salvar', exact: true })
        .isDisabled(),
    ).toBe(true);
    expect(requests.length).toBe(beforeInvalid);
    await rate2.fill('100');
    await page
      .getByRole('alert')
      .filter({ hasText: 'Resultados anteriores mantidos' })
      .waitFor({ state: 'hidden' });
    const interestFreeResponse = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().draft.owner[
          'DOM/CREDIT_CARD/ONLINE/2'
        ]?.passInterestPpm === 0,
    );
    await page
      .getByRole('button', { name: /Oferecer parcelamento sem juros/ })
      .click();
    await interestFreeResponse;
    expect(requests.at(-1).draft.interestFree).toBe(false);
    await page.waitForFunction(
      () => document.querySelectorAll('[aria-label="Calculando"]').length === 0,
    );
    expect(await rate2.inputValue()).toBe('0');
    expect(await rate2.isDisabled()).toBe(false);
    expect(await line(firstCard, 'Juros do cliente').innerText()).toMatch(
      /^R\$\s*0,00$/,
    );
    expect(await tile(firstCard, 'Cliente paga').innerText()).toMatch(
      /R\$\s*200,00$/,
    );
    const customRate = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().draft.owner[
          'DOM/CREDIT_CARD/ONLINE/2'
        ]?.passInterestPpm === 250000,
    );
    await rate2.fill('25');
    await customRate;
    expect(requests.at(-1).draft.interestFree).toBe(false);
    expect(
      requests.at(-1).draft.owner['DOM/CREDIT_CARD/ONLINE/3'].passInterestPpm,
    ).toBe(0);
    await page
      .getByRole('button', { name: /Oferecer parcelamento sem juros/ })
      .click();
    await page
      .getByRole('button', {
        name: 'Repassar juros do parcelamento',
        exact: true,
      })
      .waitFor();
    await page
      .getByRole('button', {
        name: 'Repassar juros do parcelamento',
        exact: true,
      })
      .click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('input[name$="-passInterestPpm"]')].every(
        (input) => input.value === '100',
      ),
    );
    const bulkResponse = page.waitForResponse(
      (response) =>
        response.url().includes('/simulation') &&
        response.request().postDataJSON().draft.owner[
          'DOM/CREDIT_CARD/ONLINE/2'
        ]?.passInterestPpm === 425000,
    );
    await page
      .locator('input[name="all-installments-passInterestPpm"]')
      .fill('42,5');
    await bulkResponse;
    expect(
      Object.values(requests.at(-1).draft.owner).every(
        (rule) => rule.passInterestPpm === 425000,
      ),
    ).toBe(true);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('article input')].every(
        (input) => input.value === '42,5',
      ),
    );
    // Cash methods are listed together with credit, without any installment control.
    const cash = page.getByRole('region', { name: 'Modalidades à vista' });
    expect(await cash.getByRole('heading').allInnerTexts()).toEqual([
      'Pix',
      'Débito',
      'Boleto',
    ]);
    expect(await page.getByRole('table').count()).toBe(0);
    expect(await cash.getByRole('article').count()).toBe(3);
    expect(await cash.locator('input').count()).toBe(0);
    expect(await cash.getByRole('button').count()).toBe(0);
    expect(await cash.getByText('Juros do cliente').count()).toBe(0);
    await page.goto(`http://127.0.0.1:${server.port}/?admin`);
    await page
      .getByRole('button', { name: 'Adquirente', exact: true })
      .waitFor();
    expect(await page.locator('input[name$="-passInterestPpm"]').count()).toBe(
      0,
    );
    expect(
      await page
        .getByRole('button', { name: /Oferecer parcelamento sem juros/ })
        .count(),
    ).toBe(0);
    await installment(1)
      .getByRole('button', { name: 'Editar taxas', exact: true })
      .click();
    await page.getByText('Taxas administrativas', { exact: true }).waitFor();
    expect(
      await page.getByRole('button', { name: /Nova política:/ }).count(),
    ).toBe(0);
    expect(
      await page
        .getByRole('button', { name: 'Salvar no rascunho', exact: true })
        .isEnabled(),
    ).toBe(true);
    expect(await page.locator('input[name^="contract-"]').count()).toBe(0);
    await page.locator('input[name="sim-interestPpm"]').fill('2,5');
    await page
      .getByRole('button', { name: 'Salvar no rascunho', exact: true })
      .click();
    await installment(1)
      .getByRole('columnheader', { name: 'Adquirente', exact: true })
      .waitFor();
    // The drafted SimIntPay interest shows next to the untouched acquirer one.
    expect(
      await installment(1)
        .getByRole('row')
        .filter({ hasText: 'Juros' })
        .getByRole('cell')
        .allInnerTexts(),
    ).toEqual(['0%', '2,5%']);
    const savedAdmin = page.waitForRequest(
      (request) => request.method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    const adminBody = (await savedAdmin).postDataJSON();
    expect(adminBody.owner).toBeUndefined();
    expect(adminBody.interestFree).toBeUndefined();
    expect(adminBody.lanes['DOM/CREDIT_CARD/ONLINE/1'].sim.interestPpm).toBe(
      25000,
    );
    expect(adminBody.lanes['DOM/CREDIT_CARD/ONLINE/2'].sim.interestPpm).toBe(0);
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 240000);
