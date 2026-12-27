import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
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

it('only requests eligible same-origin page patterns and reuses decoded decisions', async () => {
	const request = vi.fn(texture);
	vi.stubGlobal('fetch', request);
	for (const css of [
		'url(https://other.invalid/paper.png)',
		'url(/profile?name=paper.png)',
		'url(/sprite.png) no-repeat',
		'url(/a.png),url(/b.png)',
		'url(/photo.jpg) center / cover',
		'linear-gradient(black, white)',
	]) {
		document.body.style.background = css;
		page.apply(defaults);
		expect(request).not.toHaveBeenCalled();
	}
	document.body.style.background = 'url(/paper.png?revision=3)';
	page.apply(defaults);
	page.apply(defaults);
	await vi.waitFor(() => expect(blend()).toBe('multiply'));
	page.apply({ ...defaults, oled: true });
	expect(blend()).toBe('multiply');
	expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(0, 0, 0)');
	expect(request).toHaveBeenCalledExactlyOnceWith(
		`${location.origin}/paper.png?revision=3`,
		expect.objectContaining({ cache: 'force-cache', mode: 'same-origin', redirect: 'error' })
	);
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
	pending.resolve(await texture());
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(blend()).toBe('normal');
	document.body.removeAttribute('class');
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
