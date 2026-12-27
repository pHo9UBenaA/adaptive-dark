import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { test, expect } from '@playwright/test';

import manifest from '../../src/assets/manifest.json' with { type: 'json' };
import { extractPackage, startExtension } from './extension';

async function grantedExtension() {
	// A fixture-only required grant isolates injection from the native Chrome consent dialog.
	const dir = extractPackage(test.info());
	await writeFile(
		join(dir, 'manifest.json'),
		JSON.stringify({ ...manifest, host_permissions: ['https://granted.test/*'] })
	);
	return startExtension(dir);
}

test('automatically darkens a CSS-only texture and restores the original pixels', async () => {
	const { context, worker } = await grantedExtension();
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		const png = await page.evaluate(() => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 102;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('Canvas unavailable');
			ctx.fillStyle = 'white';
			ctx.fillRect(0, 0, 102, 102);
			ctx.fillStyle = '#f8f8f8';
			ctx.fillRect(0, 0, 30, 102);
			return canvas.toDataURL().slice('data:image/png;base64,'.length);
		});
		let analysisRequests = 0;
		await page.route('https://granted.test/**', (route) => {
			if (route.request().url().includes('/paper.png')) {
				if (route.request().resourceType() === 'fetch') analysisRequests++;
				return route.fulfill({
					contentType: 'image/png',
					headers: { 'Cache-Control': 'no-store' },
					body: Buffer.from(png, 'base64'),
				});
			}
			return route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><style>body {margin:0;background:url(/paper.png?v=1);color:black} article {background:white}</style><main>Label<article>Card</article></main>`,
			});
		});
		await page.emulateMedia({ colorScheme: 'light' });
		await page.goto('https://granted.test/');
		const gutter = () => page.screenshot({ clip: { x: 0, y: 200, width: 102, height: 1 } });
		const before = await gutter();
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('body')).toHaveCSS('background-blend-mode', 'multiply');
		await expect(page.locator('main')).not.toHaveCSS('color', 'rgb(0, 0, 0)');
		await expect(page.locator('article')).toHaveCSS('background-color', 'rgb(29, 29, 29)');
		expect((await gutter()).equals(before)).toBe(false);
		await page.evaluate(() => document.body.classList.add('route-change'));
		await expect(page.locator('body')).toHaveCSS('background-blend-mode', 'multiply');
		await page.emulateMedia({ colorScheme: 'light' });
		await expect(page.locator('body')).toHaveCSS('background-blend-mode', 'normal');
		expect((await gutter()).equals(before)).toBe(true);
		expect(analysisRequests).toBe(1);
	} finally {
		await context.close();
	}
});

test('preserves an unknown page tile across CSSOM edits, print and deactivation', async () => {
	const { context, worker } = await grantedExtension();
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		let requests = 0;
		await page.route('https://granted.test/**', (route) => {
			if (route.request().url().endsWith('/tile.svg')) {
				requests++;
				return route.fulfill({
					contentType: 'image/svg+xml',
					headers: { 'Cache-Control': 'no-store' },
					body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="ivory"/></svg>',
				});
			}
			return route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html>
				<style>body {background:url(/tile.svg);color:navy} article {background:white}</style>
				<main>Label<article>Article</article></main>`,
			});
		});
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.goto('https://granted.test/');
		const article = page.locator('article');
		await expect(article).toHaveCSS('background-color', 'rgb(29, 29, 29)');
		await expect(page.locator('main')).toHaveCSS('color', 'rgb(0, 0, 128)');
		await page.evaluate(() => {
			const rule = document.styleSheets[0]?.cssRules[1];
			if (!(rule instanceof CSSStyleRule)) throw new Error('Article rule missing');
			rule.style.backgroundColor = 'red';
		});
		await expect(article).toHaveCSS('background-color', 'rgb(106, 0, 0)', { timeout: 1000 });
		await page.emulateMedia({ media: 'print' });
		await expect(article).toHaveCSS('background-color', 'rgb(255, 0, 0)');
		await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
		await expect(article).toHaveCSS('background-color', 'rgb(106, 0, 0)');
		await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'off' } }));
		await expect(article).toHaveCSS('background-color', 'rgb(255, 0, 0)');
		expect(requests).toBe(1);
	} finally {
		await context.close();
	}
});

test('follows OS changes and restores the page without losing site edits', async () => {
	const { context, worker } = await grantedExtension();
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		await page.route('https://*.test/**', (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html>
					<body style="color: black; background: white">
						<article style="background: white">Article</article>
					</body>`,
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
			await expect(page.locator('div').last()).toHaveCSS(
				'background-color',
				'rgb(255, 255, 255)'
			);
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
