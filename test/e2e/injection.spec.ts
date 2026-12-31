import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { test, expect } from '@playwright/test';

import manifest from '../../src/assets/manifest.json' with { type: 'json' };
import { extractPackage, startExtension } from './extension';

async function grantedExtension(legacy = true) {
	// A fixture-only required grant isolates injection from the native Chrome consent dialog.
	const dir = extractPackage(test.info());
	await writeFile(
		join(dir, 'manifest.json'),
		JSON.stringify({ ...manifest, host_permissions: ['https://granted.test/*'] })
	);
	const extension = await startExtension(dir);
	if (legacy)
		await extension.worker.evaluate(() =>
			chrome.storage.local.set({ appearance: { mode: 'system' } })
		);
	return extension;
}

test('only follows an active same-origin iframe chain across navigation and settings changes', async () => {
	const { context, worker } = await grantedExtension(false);
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		const origin = 'https://granted.test';
		await page.route('**/*', (route) => {
			const path = new URL(route.request().url()).pathname;
			const frames =
				path === '/'
					? `<iframe id="lesson" src="/nested"></iframe>
				<iframe id="sandbox" sandbox="allow-scripts allow-same-origin" src="/nested"></iframe>
				<iframe id="inline" srcdoc="<iframe src='/leaf'></iframe>"></iframe>
				<iframe id="foreign" src="https://other.test/nested"></iframe>
				<iframe id="port" src="https://granted.test:8443/nested"></iframe>`
					: path === '/nested'
						? `<iframe src="${origin}/leaf"></iframe>`
						: '';
			return route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><style>body{background:white;color:black}</style><body>${frames}Lesson`,
			});
		});
		const mode = (colorStrategy: string, additionalCorrections: boolean, active = true) =>
			worker.evaluate((appearance) => chrome.storage.local.set({ appearance }), {
				mode: active ? 'force' : 'off',
				colorStrategy,
				additionalCorrections,
			});
		await mode('fixed', false);
		await page.goto(origin);
		const lesson = page.frameLocator('#lesson');
		const dark = 'rgb(23, 24, 28)';
		const white = 'rgb(255, 255, 255)';
		const body = lesson.locator('body');
		const child = lesson.frameLocator('iframe').locator('body');
		await expect(body).toHaveCSS('background-color', dark);
		await expect(child).toHaveCSS('background-color', dark);
		expect(await page.evaluate(() => Symbol.for('adaptive-dark.frames') in window)).toBe(false);
		await worker.evaluate(() =>
			chrome.storage.local.set({
				'https://granted.test/*': {
					mode: 'on',
					colorStrategy: 'fixed',
					additionalCorrections: false,
				},
			})
		);
		await page.locator('body').evaluate((element) => {
			element.style.backgroundColor = 'black';
		});
		await expect(child).toHaveCSS('background-color', white);
		await worker.evaluate(() => chrome.storage.local.remove('https://granted.test/*'));
		await expect(child).toHaveCSS('background-color', dark);
		for (const id of ['sandbox', 'foreign', 'port', 'inline']) {
			const denied = page.frameLocator(`#${id}`);
			if (id !== 'inline')
				await expect(denied.locator('body')).toHaveCSS('background-color', white);
			await expect(denied.frameLocator('iframe').locator('body')).toHaveCSS(
				'background-color',
				white
			);
		}
		await page
			.locator('#lesson')
			.evaluate((frame) => frame.setAttribute('sandbox', 'allow-same-origin'));
		await expect(child).toHaveCSS('background-color', white);
		await page.locator('#lesson').evaluate((frame) => frame.removeAttribute('sandbox'));
		await expect(child).toHaveCSS('background-color', dark);
		await page
			.locator('#lesson')
			.evaluate((frame) => frame.setAttribute('src', 'https://other.test/leaf'));
		await expect(body).toHaveCSS('background-color', white);
		await page.locator('#lesson').evaluate((frame) => frame.setAttribute('src', '/leaf'));
		await expect(body).toHaveCSS('background-color', dark);
		for (const strategy of ['fixed', 'palette', 'adaptive']) {
			for (const corrections of [false, true]) {
				await mode(strategy, corrections, false);
				await expect(body).toHaveCSS('background-color', white);
				await mode(strategy, corrections);
				await expect(body).not.toHaveCSS('background-color', white);
			}
		}
		await page.goto('https://other.test/nested');
		await expect(page.frameLocator('iframe').locator('body')).toHaveCSS(
			'background-color',
			white
		);
	} finally {
		await context.close();
	}
});

test('keeps fixed role feedback distinct across pointer and keyboard input', async () => {
	const { context, worker } = await grantedExtension(false);
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.route('https://granted.test/**', (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><style>body{background:white}button{background:white;color:black}</style>
			<nav><button>Inbox</button><button aria-pressed="true">Starred</button><button disabled>Disabled</button></nav>
			<main><div role="menu"><div role="menuitem" tabindex="0">More</div></div></main>`,
			})
		);
		await page.goto('https://granted.test/');
		const inbox = page.getByRole('button', { name: 'Inbox' });
		const selected = page.getByRole('button', { name: 'Starred' });
		const disabled = page.getByRole('button', { name: 'Disabled' });
		const background = (target: typeof inbox) =>
			target.evaluate((node) => getComputedStyle(node).backgroundColor);
		await expect(inbox).toHaveCSS('background-color', 'rgb(54, 56, 65)');
		const normal = await background(inbox);
		const pressed = await background(selected);
		const inactive = await background(disabled);
		await inbox.hover();
		const hover = await background(inbox);
		await page.mouse.down();
		const active = await background(inbox);
		await page.mouse.up();
		expect(new Set([normal, hover, active, pressed]).size).toBe(4);
		await selected.hover();
		expect(await background(selected)).toBe(pressed);
		await disabled.hover();
		expect(await background(disabled)).toBe(inactive);
		await inbox.focus();
		await page.keyboard.press('Tab');
		await expect(selected).toBeFocused();
		await expect(selected).toHaveCSS('outline-style', 'solid');
		await expect(selected).toHaveCSS('outline-offset', '2px');
		expect(await background(selected)).toBe(pressed);
		const item = page.getByRole('menuitem');
		await item.hover();
		expect(await background(item)).toBe(hover);
	} finally {
		await context.close();
	}
});

test('switches all six strategies on an injected page and restores global settings', async () => {
	const { context, worker } = await grantedExtension(false);
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.route('https://granted.test/**', (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: '<!doctype html><style>div{background:red;color:black}</style><div>Row</div><span style="background:white">Badge</span>',
			})
		);
		await page.goto('https://granted.test/');
		const original = await page.locator('div').elementHandle();
		const options = await context.newPage();
		await options.goto(new URL('options.html', worker.url()).href);
		const row = page.locator('div'),
			badge = page.locator('span');
		const dark = 'rgb(35, 38, 47)',
			red = 'rgb(117, 0, 0)',
			transparent = 'rgba(0, 0, 0, 0)';
		await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(23, 24, 28)');
		await expect(row).toHaveCSS('background-color', transparent);
		for (const strategy of ['fixed', 'palette', 'adaptive'])
			for (const enabled of [false, true]) {
				await options.locator('[name=colorStrategy]').selectOption(strategy);
				await options.locator('[name=additionalCorrections]').setChecked(enabled);
				await options.locator('.save').click();
				await expect(options.getByRole('status')).not.toBeEmpty();
				await expect(row).toHaveCSS(
					'background-color',
					strategy === 'palette' ? dark : strategy === 'fixed' ? transparent : red
				);
				await expect(badge).toHaveCSS(
					'background-color',
					enabled ? dark : 'rgb(255, 255, 255)'
				);
			}
		await worker.evaluate(() =>
			chrome.storage.local.set({
				'https://granted.test/*': {
					mode: 'on',
					colorStrategy: 'fixed',
					additionalCorrections: false,
				},
			})
		);
		await expect(row).toHaveCSS('background-color', transparent);
		await worker.evaluate(() => chrome.storage.local.remove('https://granted.test/*'));
		await expect(row).toHaveCSS('background-color', red);
		expect(await original.evaluate((node) => node.isConnected)).toBe(true);
	} finally {
		await context.close();
	}
});

test('lets Chrome update relational colors on interaction and releases them on disable', async () => {
	const { context, worker } = await grantedExtension();
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.route('https://styles.test/list.css', (route) =>
			route.fulfill({
				contentType: 'text/css',
				body: 'main:has([open]) footer {background:red}',
			})
		);
		await page.route('https://granted.test/**', (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><link rel="stylesheet" href="https://styles.test/list.css"><style>
				article,button,footer {color:black;background:white}
				main:has(button:hover) article, main:has([aria-current]) article {background:red}
			</style><main><button>Select</button><article>Message</article><footer>End</footer></main>`,
			})
		);
		await page.goto('https://granted.test/list');
		const article = page.locator('article');
		await expect(article).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		await page.locator('button').hover();
		await expect(article).toHaveCSS('background-color', 'rgb(117, 0, 0)');
		await page.mouse.move(500, 500);
		await expect(article).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		const immediate = await article.evaluate((node) => {
			node.setAttribute('aria-current', 'true');
			return getComputedStyle(node).backgroundColor;
		});
		expect(immediate).toBe('rgb(117, 0, 0)');
		const footer = page.locator('footer');
		await expect(footer).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		await article.evaluate((node) => node.toggleAttribute('open', true));
		await expect(footer).toHaveCSS('background-color', 'rgb(117, 0, 0)');
		await worker.evaluate(() => chrome.storage.local.set({ appearance: { mode: 'off' } }));
		await expect(article).toHaveCSS('background-color', 'rgb(255, 0, 0)');
	} finally {
		await context.close();
	}
});

test('renders before deferred scripts finish, preserves motion and tracks opaque form styles', async () => {
	const { context, worker } = await grantedExtension();
	const deferred = Promise.withResolvers<void>();
	try {
		await expect
			.poll(() => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts()))
			.toHaveLength(1);
		const page = await context.newPage();
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.route('https://*.test/**', async (route) => {
			const url = new URL(route.request().url());
			if (url.pathname === '/hold.js') {
				await deferred.promise;
				return route.fulfill({ contentType: 'text/javascript', body: '' });
			}
			if (url.pathname === '/form.css')
				return route.fulfill({
					contentType: 'text/css',
					body: 'article{background:white}article:has(:checked){background:red}',
				});
			if (url.pathname === '/form')
				return route.fulfill({
					contentType: 'text/html',
					body: '<!doctype html><link rel="stylesheet" href="https://styles.test/form.css"><article><input type="checkbox"></article>',
				});
			return route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><style>
				@keyframes pulse{from{background-color:white}to{background-color:red}}
				article{animation:pulse 1s linear -.5s infinite paused}
				section{position:relative;isolation:isolate;height:48px;color:black}
				div,span{position:absolute;inset:0}div{background:white;pointer-events:none}
			</style><script defer src="/hold.js"></script><article>Animated</article><section><div></div><span>Label</span></section>`,
			});
		});
		await page.goto('https://granted.test/', { waitUntil: 'commit' });
		const article = page.locator('article');
		await expect(article).toHaveCSS('background-color', 'rgb(76, 19, 24)');
		expect(
			await page.evaluate(() =>
				performance
					.getEntriesByType('navigation')
					.some(
						(entry) =>
							entry instanceof PerformanceNavigationTiming &&
							entry.domContentLoadedEventStart === 0
					)
			)
		).toBe(true);
		deferred.resolve();
		await page.waitForLoadState();
		const backing = page.locator('div');
		await expect(backing).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		await expect(page.locator('span')).toHaveCSS('color', 'rgb(232, 232, 232)');
		await backing.evaluate((node) => {
			node.style.width = '50%';
		});
		await expect(page.locator('span')).toHaveCSS('color', 'rgb(0, 0, 0)');
		await page.emulateMedia({ colorScheme: 'light' });
		await expect(article).toHaveCSS('background-color', 'rgb(255, 128, 128)');
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.goto('https://granted.test/form');
		expect(
			await page.evaluate(() => {
				try {
					return document.styleSheets[0]?.cssRules.length;
				} catch (error) {
					if (error instanceof DOMException) return error.name;
					throw error;
				}
			})
		).toBe('SecurityError');
		await expect(article).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		await page.locator('input').evaluate((input) => {
			if (input instanceof HTMLInputElement) input.checked = true;
		});
		await expect(article).toHaveCSS('background-color', 'rgb(117, 0, 0)');
		await page.emulateMedia({ colorScheme: 'light' });
		await expect(article).toHaveCSS('background-color', 'rgb(255, 0, 0)');
	} finally {
		deferred.resolve();
		await context.close();
	}
});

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
		await expect(page.locator('article')).toHaveCSS('background-color', 'rgb(35, 38, 47)');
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
		await expect(article).toHaveCSS('background-color', 'rgb(35, 38, 47)');
		await expect(page.locator('main')).toHaveCSS('color', 'rgb(0, 0, 128)');
		await page.evaluate(() => {
			const rule = document.styleSheets[0]?.cssRules[1];
			if (!(rule instanceof CSSStyleRule)) throw new Error('Article rule missing');
			rule.style.backgroundColor = 'red';
		});
		await expect(article).toHaveCSS('background-color', 'rgb(117, 0, 0)', { timeout: 1000 });
		await page.emulateMedia({ media: 'print' });
		await expect(article).toHaveCSS('background-color', 'rgb(255, 0, 0)');
		await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
		await expect(article).toHaveCSS('background-color', 'rgb(117, 0, 0)');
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
		await expect(article).toHaveCSS('background-color', 'rgb(35, 38, 47)');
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
