import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, chromium } from '@playwright/test';
import manifest from '../../src/assets/manifest.json' with { type: 'json' };

test('registered script reacts to the OS and restores the site without overwriting edits', async () => {
  // A fixture-only required grant isolates injection from the native Chrome consent dialog.
  const dir = await mkdtemp(join(tmpdir(), 'adaptive-granted-'));
  try {
    await cp('dist', dir, { recursive: true });
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({ ...manifest, host_permissions: ['https://granted.test/*'] })
    );
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    try {
      const worker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker', { timeout: 5000 }));
      await expect
        .poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
        .toHaveLength(1);
      const page = await context.newPage();
      await page.route('https://*.test/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body style="color:black;background:white"><article style="background:white">Article</article></body>',
        })
      );
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto('https://ungranted.test/');
      const article = page.locator('article');
      await expect(article).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await page.goto('https://granted.test/');
      await expect(article).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await article.evaluate((el) => {
        el.style.backgroundColor = 'orange';
      });
      await page.emulateMedia({ colorScheme: 'light' });
      await expect(article).toHaveCSS('background-color', 'rgb(255, 165, 0)');
      await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'on' } }));
      await expect(article).not.toHaveCSS('background-color', 'rgb(255, 165, 0)');
      await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'off' } }));
      await expect(article).toHaveCSS('background-color', 'rgb(255, 165, 0)');
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
