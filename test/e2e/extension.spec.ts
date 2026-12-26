import { extractPackage, launch } from './extension';
import { test, expect } from '@playwright/test';

test('first run leaves hosts ungranted and persists a local preference', async () => {
  const context = await launch(extractPackage(test.info()));
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 5000 }));
    const url = `chrome-extension://${new URL(worker.url()).host}/options.html`;
    const page = await context.newPage();
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Adaptive Dark' })).toBeVisible();
    expect((await worker.evaluate(() => chrome.permissions.getAll())).origins).toEqual([]);
    const select = page.getByRole('combobox');
    await expect(select).toHaveValue('system');
    await select.selectOption('on');
    await page.getByRole('button', { name: /^(Save|保存)$/ }).click();
    await expect(page.getByRole('status')).toHaveText(/^(Saved|保存しました)$/);
    await page.reload();
    await expect(select).toHaveValue('on');
  } finally {
    await context.close();
  }
});
