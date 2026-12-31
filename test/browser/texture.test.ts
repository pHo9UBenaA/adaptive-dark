import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

let page: ReturnType<typeof createPage>;
beforeEach(() => {
	page = createPage(document);
});
const blend = () => getComputedStyle(document.body).backgroundBlendMode;

async function texture() {
	const tile = new OffscreenCanvas(16, 16);
	const ctx = tile.getContext('2d');
	if (!ctx) throw new Error('Missing canvas');
	ctx.fillStyle = 'white';
	ctx.fillRect(0, 0, 16, 16);
	ctx.fillStyle = '#f8f8f8';
	ctx.fillRect(0, 0, 8, 8);
	return new Response(await tile.convertToBlob());
}

afterEach(() => {
	page.restore();
	document.body.removeAttribute('style');
	document.documentElement.removeAttribute('style');
});

it.each([false, true])(
	'blends fixed page images without analysis (corrections: %s)',
	async (additionalCorrections) => {
		const request = vi.fn(texture);
		vi.stubGlobal('fetch', request);
		const root = document.documentElement;
		const style = document.createElement('style');
		style.textContent = 'body{background-image:url(/paper.png);color:#494949}';
		document.body.append(style);
		try {
			page.apply({ ...defaults, colorStrategy: 'fixed', additionalCorrections });
			const body = getComputedStyle(document.body);
			expect(blend()).toBe('multiply');
			expect(body.backgroundColor).toBe('rgb(23, 24, 28)');
			expect(body.color).toBe('rgb(232, 232, 232)');
			root.style.background = 'url(/photo.jpg) center / cover no-repeat';
			root.style.backgroundBlendMode = 'screen';
			document.body.style.background = 'url(/new.png)';
			await new Promise(requestAnimationFrame);
			expect(getComputedStyle(root).backgroundBlendMode).toBe('multiply');
			expect(getComputedStyle(root).backgroundColor).toBe('rgb(23, 24, 28)');
			expect(body.backgroundColor).toBe('rgb(23, 24, 28)');
			expect(body.backgroundImage).toContain('/new.png');
			expect(request).not.toHaveBeenCalled();
			page.restore();
			expect(blend()).toBe('normal');
			expect(getComputedStyle(root).backgroundBlendMode).toBe('screen');
			expect(body.color).toBe('rgb(73, 73, 73)');
		} finally {
			style.remove();
		}
	}
);

it('keeps fixed image blending on the root without disabling protection inside the page', () => {
	const root = document.documentElement;
	const card = document.createElement('article');
	root.style.backgroundImage = card.style.backgroundImage = 'url(/photo.jpg)';
	document.body.append(card);
	try {
		page.apply({ ...defaults, colorStrategy: 'fixed', additionalCorrections: true });
		expect(getComputedStyle(root).backgroundColor).toBe('rgb(23, 24, 28)');
		expect(getComputedStyle(root).color).toBe('rgb(232, 232, 232)');
		expect(getComputedStyle(card).backgroundBlendMode).toBe('normal');
		expect(getComputedStyle(card).backgroundColor).toBe('rgba(0, 0, 0, 0)');
	} finally {
		card.remove();
	}
});

it('only blends verified palette textures with corrections enabled', async () => {
	const request = vi.fn(texture);
	vi.stubGlobal('fetch', request);
	const style = document.createElement('style');
	style.textContent = 'body{background-image:url(/paper.png);color:#494949}';
	document.body.append(style);
	const palette = { ...defaults, colorStrategy: 'palette' as const };
	try {
		page.apply({ ...palette, additionalCorrections: false });
		expect(blend()).toBe('normal');
		expect(request).not.toHaveBeenCalled();
		page.apply({ ...palette, additionalCorrections: true });
		await vi.waitFor(() => expect(blend()).toBe('multiply'));
		expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(23, 24, 28)');
		expect(getComputedStyle(document.documentElement).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		document.body.style.background = 'url(/photo.jpg) center / cover no-repeat';
		page.apply(palette);
		expect(blend()).toBe('normal');
		expect(request).toHaveBeenCalledOnce();
	} finally {
		style.remove();
	}
});

it('only requests eligible same-origin page patterns and reuses decoded decisions', async () => {
	const request = vi.fn(texture);
	vi.stubGlobal('fetch', request);
	for (const css of [
		'url(https://other.invalid/paper.png)',
		'url(/profile?name=paper.png)',
		'url(/sprite.png) no-repeat',
		'url(/paper.gif)',
		'url(/paper.png) padding-box',
		'url(/a.png),url(/b.png)',
		'url(/photo.jpg) center / cover',
		'linear-gradient(black, white)',
	]) {
		document.body.style.background = css;
		page.apply(defaults);
		expect(request).not.toHaveBeenCalled();
	}
	const close = vi.spyOn(ImageBitmap.prototype, 'close');
	document.body.style.background = 'url(/paper.png?revision=3)';
	page.apply(defaults);
	page.apply(defaults);
	await vi.waitFor(() => expect(blend()).toBe('multiply'));
	expect(close).toHaveBeenCalledOnce();
	page.apply({ ...defaults, oled: true });
	expect(blend()).toBe('multiply');
	expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(0, 0, 0)');
	expect(request).toHaveBeenCalledExactlyOnceWith(
		`${location.origin}/paper.png?revision=3`,
		expect.objectContaining({ cache: 'force-cache', mode: 'same-origin', redirect: 'error' })
	);
});

it('updates CSS page imagery after decoding without resampling unrelated nodes', async () => {
	const pending = Promise.withResolvers<Response>();
	vi.stubGlobal(
		'fetch',
		vi.fn(() => pending.promise)
	);
	const style = document.createElement('style');
	style.textContent = 'body{background:url(/paper.png)}article{background:white}';
	const card = document.createElement('article');
	const removed = document.createElement('div');
	const cleared = document.createElement('section');
	removed.style.backgroundImage = 'url(data:,)';
	cleared.style.backgroundImage = 'url(data:,)';
	document.body.append(style, card, removed, cleared);
	try {
		page.apply(defaults);
		removed.remove();
		cleared.style.backgroundImage = 'none';
		await new Promise(requestAnimationFrame);
		await new Promise(requestAnimationFrame);
		const reads = vi.spyOn(window, 'getComputedStyle');
		card.dispatchEvent(new Event('load'));
		expect(reads).not.toHaveBeenCalled();
		pending.resolve(await texture());
		await vi.waitFor(() => expect(blend()).toBe('multiply'));
		expect(
			reads.mock.calls.some(([node]) => node === card || node === removed || node === cleared)
		).toBe(false);
	} finally {
		document.body.replaceChildren();
	}
});

it('cancels pending analysis on restore and ignores a stale response', async () => {
	const pending = Promise.withResolvers<Response>();
	const request = vi.fn<typeof fetch>(() => pending.promise);
	vi.stubGlobal('fetch', request);
	document.body.style.background = 'url(/pending.png)';
	page.apply(defaults);
	document.body.classList.toggle('rerender');
	await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
	page.restore();
	expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
	const decode = vi.spyOn(window, 'createImageBitmap');
	pending.resolve(await texture());
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(blend()).toBe('normal');
	expect(decode).not.toHaveBeenCalled();
	document.body.removeAttribute('class');
});

it('accepts the exact size limits across chunks and cancels an overflowing stream', async () => {
	const canvas = new OffscreenCanvas(128, 128);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Missing canvas');
	ctx.fillStyle = 'white';
	ctx.fillRect(0, 0, 128, 128);
	ctx.fillStyle = '#f0f0f0';
	ctx.fillRect(127, 127, 1, 1);
	const png = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
	const cancel = vi.fn();
	function stream(extra: number) {
		return new Response(
			new ReadableStream({
				start(controller) {
					controller.enqueue(png.slice(0, 12));
					controller.enqueue(png.slice(12));
					controller.enqueue(new Uint8Array(256 * 1024 - png.length + extra));
					if (!extra) controller.close();
				},
				cancel,
			})
		);
	}
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValueOnce(stream(1)).mockResolvedValueOnce(stream(0))
	);
	document.body.style.background = 'url(/overflow.png)';
	page.apply(defaults);
	await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(blend()).toBe('normal');
	document.body.style.background = 'url(/limit.png)';
	page.apply(defaults);
	await vi.waitFor(() => expect(blend()).toBe('multiply'));
});

it('rejects oversized transfers and dimensions before decoding', async () => {
	const wide = new OffscreenCanvas(129, 10);
	const tall = new OffscreenCanvas(10, 129);
	wide.getContext('2d');
	tall.getContext('2d');
	const request = vi
		.fn(texture)
		.mockResolvedValueOnce(new Response(new Uint8Array(256 * 1024 + 1)))
		.mockResolvedValueOnce(new Response(await wide.convertToBlob()))
		.mockResolvedValueOnce(new Response(await tall.convertToBlob()));
	vi.stubGlobal('fetch', request);
	const decode = vi.spyOn(window, 'createImageBitmap');
	for (const name of ['oversized', 'wide', 'tall']) {
		document.body.style.background = `url(/${name}.png)`;
		page.apply(defaults);
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(blend()).toBe('normal');
	}
	expect(request).toHaveBeenCalledTimes(3);
	expect(decode).not.toHaveBeenCalled();
});

it('converts the surface behind thin edge strips, not banners, sprites or centered images', async () => {
	const request = vi.fn(async (url: string) => {
		const canvas = new OffscreenCanvas(80, url.endsWith('strip.png') ? 3 : 24);
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Missing canvas');
		ctx.fillStyle = 'orange';
		ctx.fillRect(0, 0, 80, 24);
		return new Response(await canvas.convertToBlob());
	});
	vi.stubGlobal('fetch', request);
	const header = document.createElement('header');
	const banner = document.createElement('footer');
	const sprite = document.createElement('button');
	const centered = document.createElement('nav');
	header.style.background = 'white url(/strip.png) repeat-x';
	banner.style.background = 'white url(/banner.png) repeat-x';
	sprite.style.background = 'white url(/sprite.png) repeat-x';
	centered.style.background = 'white url(/center.png) center repeat-x';
	document.body.append(header, banner, sprite, centered);
	try {
		for (const background of [
			'white url(/single.png) no-repeat',
			'transparent url(/transparent.png) repeat-x',
		]) {
			header.style.background = background;
			page.apply(defaults);
		}
		header.style.background = 'white url(/strip.png) repeat-x';
		page.apply(defaults);
		await vi.waitFor(() =>
			expect(getComputedStyle(header).backgroundColor).toBe('rgb(35, 38, 47)')
		);
		expect(getComputedStyle(header).backgroundImage).toContain('/strip.png');
		expect(getComputedStyle(header).backgroundBlendMode).toBe('normal');
		for (const element of [banner, sprite, centered])
			expect(getComputedStyle(element).backgroundColor).toBe('rgb(255, 255, 255)');
		expect(request).toHaveBeenCalledTimes(2);
		page.restore();
		expect(getComputedStyle(header).backgroundColor).toBe('rgb(255, 255, 255)');
	} finally {
		document.body.replaceChildren();
	}
});

it('bounds analysis across distinct URLs and keeps a horizontal GIF separator intact', async () => {
	// GIF89a logical screen, 1 by 1, with a single opaque pixel.
	const gif = Uint8Array.from(
		atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='),
		(letter) => letter.codePointAt(0) ?? 0
	);
	const request = vi.fn(async () => new Response(gif));
	vi.stubGlobal('fetch', request);
	const header = document.createElement('header');
	document.body.append(header);
	try {
		for (let i = 0; i < 8; i++) {
			header.style.background = `white url(/stripe-${i}.gif) bottom repeat-x`;
			page.apply(defaults);
			await vi.waitFor(() =>
				expect(getComputedStyle(header).backgroundColor).toBe('rgb(35, 38, 47)')
			);
		}
		header.style.background = 'white url(/ninth.gif) repeat-x';
		page.apply(defaults);
		expect(request).toHaveBeenCalledTimes(8);
		expect(getComputedStyle(header).backgroundColor).toBe('rgb(255, 255, 255)');
	} finally {
		header.remove();
	}
});

it('keeps failed images unmodified and can inspect a replacement', async () => {
	const request = vi
		.fn(texture)
		.mockRejectedValueOnce(new Error('offline'))
		.mockResolvedValueOnce(new Response('missing', { status: 404 }))
		.mockResolvedValueOnce(new Response('not an image'));
	vi.stubGlobal('fetch', request);
	for (const name of ['offline', 'missing', 'invalid', 'success']) {
		document.body.style.background = `url(/${name}.png)`;
		page.apply(defaults);
		await new Promise((resolve) => requestAnimationFrame(resolve));
		if (name !== 'success') expect(blend()).toBe('normal');
	}
	await vi.waitFor(() => expect(blend()).toBe('multiply'));
	expect(request).toHaveBeenCalledTimes(4);
});
