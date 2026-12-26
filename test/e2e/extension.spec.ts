import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { test, expect, type BrowserContext } from '@playwright/test';

import { extractPackage, startExtension } from './extension';

async function optionsPage(context: BrowserContext, url: string) {
	// Chrome may reuse the initial blank tab instead of creating a new page.
	const options = () => context.pages().find((tab) => tab.url() === url);
	await expect.poll(() => options()?.url()).toBe(url);
	const page = options();
	if (!page) throw new Error('Options page closed before setup');
	return page;
}

test('first run requests no hosts and saved settings survive a browser restart', async () => {
	const directory = extractPackage(test.info());
	const profile = await mkdtemp(join(tmpdir(), 'adaptive-profile-'));
	try {
		const { context, worker } = await startExtension(directory, profile);
		const url = `chrome-extension://${new URL(worker.url()).host}/options.html`;
		try {
			const page = await optionsPage(context, url);
			await expect(page.getByRole('heading', { name: 'Adaptive Dark' })).toBeVisible();
			expect((await worker.evaluate(() => chrome.permissions.getAll())).origins).toEqual([]);
			const select = page.getByRole('combobox');
			await expect(select).toHaveValue('system');
			await select.selectOption('on');
			await page.getByRole('button', { name: /^(Save|保存)$/ }).click();
			await expect(page.getByRole('status')).toHaveText(/^(Saved|保存しました)$/);
		} finally {
			await context.close();
		}

		const reopened = await startExtension(directory, profile);
		try {
			await reopened.worker.evaluate(() => chrome.runtime.openOptionsPage());
			const page = await optionsPage(reopened.context, url);
			await expect(page.getByRole('combobox')).toHaveValue('on');
		} finally {
			await reopened.context.close();
		}
	} finally {
		await rm(profile, { recursive: true, force: true });
	}
});
