import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';
import { compiledCss } from '../../tests/compiled-css.mjs';

test('admin manages platforms and selects product financial owners', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/platform-selection-browser-entry.tsx'],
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
  const css = await compiledCss();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new Response(
        new URL(request.url).pathname === '/app.js'
          ? script
          : `<html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><div id="root" style="padding:24px;max-width:1000px;margin:auto"></div><script src="/app.js"></script>`,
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
    page.on('pageerror', (error) => console.error(error.message));
    const requests = [];
    let created;
    const atlas = {
      tag: 'ATLAS',
      name: 'Atlas',
      isActive: true,
      ownerUserId: 'grupo-sim',
    };
    const areaflix = {
      tag: 'AREAFLIX',
      name: 'Áreaflix',
      isActive: true,
      ownerUserId: 'grupo-sim',
    };
    const other = {
      id: 'other-id',
      tag: 'OTHER',
      name: 'Outra loja',
      isActive: true,
      ownerUserId: 'other',
    };
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      requests.push(path);
      if (path === '/api/auth/me')
        return route.fulfill({
          json: { data: { id: 'admin', isAdmin: true } },
        });
      if (path === '/api/platforms/owned')
        return route.fulfill({ json: { data: [] } });
      if (path === '/api/admin/users')
        return route.fulfill({
          json: {
            data: [
              {
                id: 'admin',
                name: 'Admin',
                email: 'admin@test.com',
                isAdmin: true,
              },
              {
                id: 'other',
                name: 'Maria Silva',
                email: 'maria@test.com',
                isAdmin: false,
              },
            ],
            total: 2,
            pageSize: 20,
          },
        });
      if (path === '/api/platforms' && route.request().method() === 'POST') {
        created = route.request().postDataJSON();
        return route.fulfill({
          json: { data: { ...created, id: 'new', isActive: true } },
        });
      }
      if (path === '/api/platforms')
        return route.fulfill({ json: { data: [atlas, areaflix, other] } });
      if (path === '/api/platforms/other-id/integrations/settings')
        return route.fulfill({
          json: {
            data: {
              INBOUND_TOKEN: 'admin-inbound-token',
              INBOUND_OPERATIONS: 'payments:read',
              WEBHOOK_SECRET: 'admin-webhook-secret',
              WEBHOOK_URL: 'https://outraloja.com.br/webhook',
            },
          },
        });
      if (path === '/api/relatorios/plataformas')
        return route.fulfill({
          json: {
            data: [atlas, areaflix, other].map((row) => ({
              ...row,
              id: row.tag,
            })),
            total: 3,
            page: 1,
            pageSize: 10,
          },
        });
      if (path === '/api/admin/relatorios/saldos-plataformas') {
        const page = Number(
          new URL(route.request().url()).searchParams.get('page'),
        );
        // Several platforms can share an owner; pagination counts platforms, not unique owners.
        return route.fulfill({
          json: {
            data:
              page === 1
                ? [
                    { owner: { id: 'grupo-sim', name: 'Grupo SIM' } },
                    { owner: { id: 'grupo-sim', name: 'Grupo SIM' } },
                  ]
                : [{ owner: { id: 'other', name: 'Maria Silva' } }],
            total: 3,
            pageSize: 2,
          },
        });
      }
      return route.fulfill({ status: 500, json: { message: 'Falha local' } });
    });
    if (!process.env.PRODUCT_OWNER_ONLY) {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page
        .getByRole('button', { name: /Selecionar ou gerenciar plataformas/ })
        .click();
      const manager = page.getByRole('dialog', {
        name: 'Gerenciar plataformas',
      });
      await manager.getByRole('button', { name: /^Outra loja/ }).waitFor();
      expect(requests).toContain('/api/platforms');
      expect(requests).not.toContain('/api/platforms/owned');
      await manager
        .getByRole('button', { name: 'Criar plataforma', exact: true })
        .click();
      await page
        .getByPlaceholder('Ex: Minha loja', { exact: true })
        .last()
        .fill('Nova loja');
      expect(
        await manager
          .getByRole('button', { name: 'Criar plataforma', exact: true })
          .isDisabled(),
      ).toBe(true);
      await manager.getByRole('combobox', { name: 'Proprietário' }).click();
      await page.getByText('Maria Silva', { exact: true }).waitFor();
      expect(await page.getByRole('option', { name: /Admin/ }).count()).toBe(0);
      await page.getByText('Maria Silva', { exact: true }).click();
      await manager
        .getByRole('button', { name: 'Criar plataforma', exact: true })
        .click();
      await page.waitForFunction(() =>
        document.body.textContent.includes('Plataforma criada'),
      );
      expect(created.ownerUserId).toBe('other');
      await page.keyboard.press('Escape');
      await page.goto(`http://127.0.0.1:${server.port}/?admin`);
      await page.getByRole('button', { name: /Selecionar alvo/ }).click();
      const picker = page.getByRole('dialog', {
        name: 'Selecionar alvo',
      });
      expect(
        await picker.getByRole('button', { name: 'Padrão global' }).count(),
      ).toBe(1);
      await page.waitForFunction(() =>
        document.body.textContent.includes('Usuário: Maria Silva'),
      );
      expect(
        await picker
          .getByRole('button', { name: /Outra loja.*Usuário: Maria Silva/ })
          .count(),
      ).toBe(1);
      expect(
        await picker
          .getByRole('button', { name: /Atlas.*Usuário: Grupo SIM/ })
          .count(),
      ).toBe(1);
      expect(
        await picker
          .getByRole('button', { name: /Áreaflix.*Usuário: Grupo SIM/ })
          .count(),
      ).toBe(1);
      expect(
        await picker.getByText('Nome do proprietário indisponível').count(),
      ).toBe(0);

      expect(
        await picker.getByRole('button', { name: 'Criar plataforma' }).count(),
      ).toBe(0);
      expect(
        await picker.getByRole('button', { name: /Excluir/ }).count(),
      ).toBe(0);
      await picker.getByRole('button', { name: /Outra loja/ }).click();
      await page.waitForFunction(() =>
        document.querySelector('header')?.textContent.includes('Outra loja'),
      );
      expect(requests).toContain('/api/platforms/OTHER/financial-policy');
      await page
        .getByRole('button', { name: 'Configurações', exact: true })
        .click();
      await page.getByText('admin-inbound-token', { exact: true }).waitFor();
      await page.getByText('admin-webhook-secret', { exact: true }).waitFor();
      await page
        .getByRole('button', { name: 'Descartar', exact: true })
        .click();
      await page.getByRole('button', { name: /Selecionar alvo/ }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Padrão global' })
        .click();
      await page.waitForFunction(() =>
        document.querySelector('header')?.textContent.includes('Padrão global'),
      );
    }
    await page.goto(`http://127.0.0.1:${server.port}/?product`);
    const fs = await import('node:fs/promises');
    await fs.mkdir('/tmp/simintpay-owner-screenshots', { recursive: true });
    for (const mode of ['light', 'dark']) {
      await page.goto(`http://127.0.0.1:${server.port}/?product&${mode}`);
      await page.evaluate(
        (theme) => (document.documentElement.dataset.theme = theme),
        mode,
      );
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 850 });
        // A platform is the default destination; the owner replaces it through the switch.
        await page.getByRole('combobox', { name: 'Plataforma' }).waitFor();
        expect(
          await page.getByRole('combobox', { name: 'Proprietário' }).count(),
        ).toBe(0);
        await page
          .getByRole('switch', {
            name: 'Usar proprietário em vez de plataforma',
          })
          .click();
        await page.getByRole('combobox', { name: 'Proprietário' }).waitFor();
        expect(
          await page.getByRole('combobox', { name: 'Plataforma' }).count(),
        ).toBe(0);
        expect(
          await page
            .getByRole('combobox', { name: 'Proprietário' })
            .getAttribute('aria-required'),
        ).toBe('true');
        await page.screenshot({
          path: `/tmp/simintpay-owner-screenshots/${mode}-${width}-empty.png`,
        });
        expect(
          await page
            .getByRole('button', { name: 'Salvar destino' })
            .isDisabled(),
        ).toBe(true);
        await page.getByRole('combobox', { name: 'Proprietário' }).click();
        await page.getByRole('option', { name: /Maria Silva/ }).waitFor();
        await page.screenshot({
          path: `/tmp/simintpay-owner-screenshots/${mode}-${width}-options.png`,
        });
        expect(await page.getByRole('option', { name: /Admin/ }).count()).toBe(
          0,
        );
        await page.getByRole('option', { name: /Maria Silva/ }).click();
        await page.getByRole('button', { name: 'Salvar destino' }).click();
        expect(
          JSON.parse(await page.locator('#destination').textContent()),
        ).toEqual({ plataformas: [], ownerUserId: 'other' });
        await page.screenshot({
          path: `/tmp/simintpay-owner-screenshots/${mode}-${width}-selected.png`,
        });
        await page.reload();
        await page.evaluate(
          (theme) => (document.documentElement.dataset.theme = theme),
          mode,
        );
      }
    }
    await page.getByRole('combobox', { name: 'Plataforma' }).click();
    expect(await page.getByText(/Usuário:/).count()).toBe(0);
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `/tmp/platform-options-${width}.png` });
    }
    const otherOption = page.getByRole('option', { name: /^Outra loja$/ });
    if (!(await otherOption.isVisible())) {
      await page.getByRole('combobox', { name: 'Plataforma' }).click();
    }
    await otherOption.click();
    await page.waitForFunction(() =>
      document
        .querySelector('button[role="combobox"]')
        ?.textContent?.includes('Outra loja'),
    );
    await page.getByRole('button', { name: 'Salvar destino' }).click();
    expect(
      JSON.parse(await page.locator('#destination').textContent()),
    ).toEqual({ plataformas: ['OTHER'] });
    expect(
      await page.getByText(/Nome do proprietário indisponível/).count(),
    ).toBe(0);
  } finally {
    await browser.close();
    server.stop(true);
  }
}, 360000);
