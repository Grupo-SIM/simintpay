import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

/** Browser used by every component test: CHROME_PATH, else Playwright's own Chromium, else system Chrome. */
export function chromiumPath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const bundled = chromium.executablePath();
  return existsSync(bundled) ? bundled : '/usr/bin/google-chrome-stable';
}
