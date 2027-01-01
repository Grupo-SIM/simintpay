import { expect, test } from 'bun:test';
import { chromium } from 'playwright-core';
import { chromiumPath } from '../../tests/chromium-path.mjs';
import { compiledCss } from '../../tests/compiled-css.mjs';

test('product select shows the platform badge and searches by platform', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.dir + '/product-dropdown-browser-entry.tsx'],
    target: 'browser',
    define: { 'process.env': '{}', 'process.env.NODE_ENV': '"test"' },
  });
  if (!bundle.success) throw new Error(bundle.logs.join('\n'));
  const script = await bundle.outputs[0].text();
  const css = await compiledCss();
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ['--no-sandbox'],
  });
  const shots = process.env.SCREENSHOT_DIR;
  try {
    for (const width of [820, 375])
      for (const theme of ['light', 'dark']) {
        const page = await browser.newPage({
          viewport: { width, height: 420 },
        });
        await page.setContent(
          `<html class="${theme}"><style>${css}</style><body><div id="root" style="padding:24px"></div></body></html>`,
        );
        await page.addScriptTag({ content: script });
        const trigger = page.getByRole('button', { name: 'Produto' });
        await trigger.click();
        expect(
          await page.getByRole('option', { name: '757 Presets' }).innerText(),
        ).toMatch(/atlas/i);
        if (shots)
          await page.screenshot({
            path: `${shots}/${width}-${theme}-open.png`,
          });
        await page.getByLabel('Buscar produto').fill('areaflix');
        await page
          .getByRole('option', { name: '757 Presets' })
          .waitFor({ state: 'detached' });
        expect(await page.getByRole('option').count()).toBe(1);
        await page.getByRole('option').click();
        expect(await trigger.innerText()).toMatch(/áreaflix/i);
        expect(
          await trigger.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        if (shots)
          await page.screenshot({
            path: `${shots}/${width}-${theme}-selected.png`,
          });
        await page.close();
      }
  } finally {
    await browser.close();
  }
}, 60_000);
