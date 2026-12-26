import { writeFile } from 'node:fs/promises';
import { extractPackage, launch } from './extension';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import manifest from '../../src/assets/manifest.json' with { type: 'json' };

test('registered script reacts to the OS and restores the site without overwriting edits', async () => {
  // A fixture-only required grant isolates injection from the native Chrome consent dialog.
  const dir = extractPackage(test.info());
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({ ...manifest, host_permissions: ['https://granted.test/*'] })
  );
  const context = await launch(dir);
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
    const original = await article.screenshot();
    const bounds = await article.boundingBox();
    await page.goto('https://granted.test/');
    await expect(article).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
    expect(await article.boundingBox()).toEqual(bounds);
    expect((await article.screenshot()).equals(original)).toBe(false);
    await page.emulateMedia({ media: 'print' });
    await expect(article).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    expect((await article.screenshot()).equals(original)).toBe(true);
    await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
    await expect(article).toHaveCSS('background-color', 'rgb(29, 29, 29)');
    if (process.env.STRESS === 'true') {
      await page.evaluate(() => {
        const fragment = document.createDocumentFragment();
        for (let index = 0; index < 10000; index++) {
          const row = document.createElement('div');
          row.style.backgroundColor = 'white';
          row.textContent = String(index);
          fragment.append(row);
        }
        document.body.append(fragment);
      });
      await expect(page.locator('div').last()).not.toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)'
      );
    }
    await article.evaluate((el) => {
      el.style.backgroundColor = 'orange';
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(article).toHaveCSS('background-color', 'rgb(255, 165, 0)');
    if (process.env.STRESS === 'true')
      await expect(page.locator('div').last()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const edited = await article.screenshot();
    await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'on' } }));
    await expect(article).not.toHaveCSS('background-color', 'rgb(255, 165, 0)');
    await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'off' } }));
    await expect(article).toHaveCSS('background-color', 'rgb(255, 165, 0)');
    expect((await article.screenshot()).equals(edited)).toBe(true);
  } finally {
    await context.close();
  }
});
