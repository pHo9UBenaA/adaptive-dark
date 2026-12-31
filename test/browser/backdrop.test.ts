import { afterEach, expect, it, vi } from 'vitest';

import { colorReader } from '../../src/adapters/dom/colors';
import { createPage } from '../../src/adapters/dom/page';
import { contrast, defaults } from '../../src/domain/palette';
import { blend } from '../../src/domain/theme';

const page = createPage(document);
const white = 'rgb(255, 255, 255)';
const dark = 'rgb(35, 38, 47)';

function card(parent: ParentNode) {
	const article = document.createElement('article');
	article.style.background = 'white';
	parent.append(article);
	return article;
}

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	document.body.removeAttribute('style');
	document.documentElement.removeAttribute('style');
});

it('corrects low-contrast text after alpha compositing without revealing hidden text', () => {
	const faded = card(document.body);
	faded.style.color = 'rgba(0, 0, 0, .25)';
	const visible = card(document.body);
	visible.style.color = 'rgba(0, 0, 0, .8)';
	const hidden = card(document.body);
	hidden.style.color = 'transparent';
	page.apply(defaults);
	const ink = colorReader()(getComputedStyle(faded).color);
	if (!ink) throw new Error('Missing foreground');
	const surface = [35, 38, 47] as const;
	expect(contrast(blend(ink.color, surface, ink.alpha), surface)).toBeGreaterThanOrEqual(4.5);
	expect(ink.alpha).toBeLessThan(1);
	expect(getComputedStyle(visible).color).toMatch(/, 0.8\)$/);
	expect(getComputedStyle(hidden).color).toBe('rgba(0, 0, 0, 0)');
});

function tile(ink: string, width = 8, height = 8) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('Canvas missing');
	context.fillStyle = 'white';
	context.fillRect(0, 0, width, height);
	context.clearRect(0, 0, 4, 4);
	context.fillStyle = ink;
	context.fillRect(0, 0, 4, 4);
	return canvas.toDataURL();
}

it('blends a verified page pattern without painting the root, child media or a competing layer', async () => {
	const sample = new Image();
	sample.src = tile('#f8f8f8');
	await sample.decode();
	document.body.append(sample);
	document.body.style.backgroundImage = `url("${sample.src}")`;
	const original = getComputedStyle(document.body).backgroundImage;
	const root = document.documentElement;
	const canvas = getComputedStyle(root).backgroundColor;
	page.apply(defaults);
	expect(getComputedStyle(document.body).backgroundBlendMode).toBe('multiply');
	expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(23, 24, 28)');
	expect(getComputedStyle(root).backgroundColor).toBe(canvas);
	expect(getComputedStyle(sample).filter).toBe('none');
	expect(getComputedStyle(document.body).backgroundImage).toBe(original);
	document.body.style.backgroundRepeat = 'no-repeat';
	await vi.waitFor(() =>
		expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal')
	);
	document.body.style.backgroundRepeat = 'repeat';
	root.style.backgroundColor = 'white';
	page.apply(defaults);
	expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal');
	page.restore();
	expect(getComputedStyle(document.body).backgroundImage).toBe(original);
});

it('requires the exact small, opaque page tile, not a similar image or a local decoration', async () => {
	const unrelated = new Image();
	unrelated.src = tile('#f0f0f0');
	await unrelated.decode();
	document.body.append(unrelated);
	for (const url of [
		tile('#f8f8f8', 129),
		tile('#f8f8f8', 8, 129),
		tile('rgba(255,255,255,.5)'),
	]) {
		const sample = new Image();
		sample.src = url;
		await sample.decode();
		document.body.append(sample);
		document.body.style.backgroundImage = `url("${url}")`;
		page.apply(defaults);
		expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal');
		page.restore();
	}
	const banner = card(document.body);
	banner.style.backgroundImage = `url("${unrelated.src}")`;
	page.apply(defaults);
	expect(getComputedStyle(banner).backgroundBlendMode).toBe('normal');
});

it('respects authored sizing, blending, attachment and root imagery', async () => {
	const sample = new Image();
	sample.src = tile('#f8f8f8');
	await sample.decode();
	document.body.append(sample);
	for (const css of [
		'background-size:cover',
		'background-blend-mode:screen',
		'background-attachment:fixed',
		'',
	]) {
		document.body.style.cssText = `background-image:url("${sample.src}");${css}`;
		if (!css) document.documentElement.style.backgroundImage = 'linear-gradient(white,ivory)';
		const blend = getComputedStyle(document.body).backgroundBlendMode;
		page.apply(defaults);
		expect(getComputedStyle(document.body).backgroundBlendMode).toBe(blend);
		page.restore();
	}
});

it('rechecks late tile evidence and falls back when pixel access fails', async () => {
	const sample = new Image();
	const url = tile('#f0f0f0');
	document.body.style.backgroundImage = `url("${url}")`;
	document.body.append(sample);
	page.apply(defaults);
	expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal');
	sample.src = url;
	await sample.decode();
	await vi.waitFor(() =>
		expect(getComputedStyle(document.body).backgroundBlendMode).toBe('multiply')
	);
	vi.spyOn(OffscreenCanvasRenderingContext2D.prototype, 'getImageData').mockImplementationOnce(
		() => {
			throw new DOMException('tainted', 'SecurityError');
		}
	);
	page.apply(defaults);
	expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal');
});

it('leaves unverified, colored and high-contrast patterns untouched', async () => {
	for (const ink of ['#f8f8f8', 'red', 'black', 'white', '#f0f1f0', '#f0f0f1']) {
		const sample = new Image();
		sample.src = tile(ink);
		await sample.decode();
		if (ink !== '#f8f8f8') document.body.append(sample);
		document.body.style.backgroundImage = `url("${sample.src}")`;
		page.apply(defaults);
		expect(getComputedStyle(document.body).backgroundBlendMode).toBe('normal');
		page.restore();
	}
});

it.each([
	'linear-gradient(120deg, white 10%, ivory 90%)',
	'radial-gradient(circle, white, gainsboro)',
	'repeating-conic-gradient(white 0deg, ivory 20deg)',
])('darkens light gradient stops and restores %s', (gradient) => {
	document.body.style.backgroundImage = gradient;
	const original = getComputedStyle(document.body).backgroundImage;
	const label = document.createElement('span');
	document.body.append(label);
	page.apply(defaults);
	const image = getComputedStyle(document.body).backgroundImage;
	expect(image).not.toBe(original);
	expect(image.replaceAll(/rgb\([^)]+\)/g, '*')).toBe(original.replaceAll(/rgb\([^)]+\)/g, '*'));
	expect(image).toContain('rgb(23, 24, 28)');
	expect(getComputedStyle(label).color).toBe('rgb(232, 232, 232)');
	page.restore();
	expect(getComputedStyle(document.body).backgroundImage).toBe(original);
});

it('keeps distinct gradient stops out of the adjacent flat-surface cache', () => {
	const flat = card(document.body);
	const shaded = card(document.body);
	shaded.style.backgroundImage = 'linear-gradient(white, rgb(160,160,160))';
	const authored = getComputedStyle(shaded).backgroundImage;
	page.apply(defaults);
	expect(getComputedStyle(flat).backgroundImage).toBe('none');
	const result = getComputedStyle(shaded).backgroundImage;
	expect(result).not.toBe(authored);
	expect(result).toContain('rgb(35, 38, 47)');
	expect(new Set(result.match(/rgb\([^)]+\)/g)).size).toBe(2);
});

it('preserves a gradient mask, mixed layers and images used for text clipping', () => {
	for (const background of [
		'linear-gradient(white,transparent)',
		'linear-gradient(white,ivory), url("data:,")',
		'linear-gradient(white,ivory) text',
		'linear-gradient(white,ivory) no-repeat',
		'linear-gradient(white,ivory) center / 50% 50%',
		'linear-gradient(in oklab, white, ivory)',
		'linear-gradient(white,rgb(159,200,200) 80%)',
	]) {
		const element = document.createElement('section');
		element.style.background = background;
		document.body.append(element);
		const source = getComputedStyle(element).backgroundImage;
		page.apply(defaults);
		expect(getComputedStyle(element).backgroundImage).toBe(source);
		page.restore();
	}
});

it('restores mapped inherited ink on CSS cards inside an unverified page image', async () => {
	const style = document.createElement('style');
	style.textContent =
		'body{color:#212529;background:#f5f5f5 url(data:,)} section.card{background:white}';
	const section = document.createElement('section');
	const label = document.createElement('span');
	section.append(label);
	section.className = 'card';
	document.body.append(style, section);
	page.apply(defaults);
	const original = 'rgb(33, 37, 41)';
	expect(getComputedStyle(document.body).color).toBe(original);
	expect(getComputedStyle(section).backgroundColor).toBe(dark);
	expect(getComputedStyle(label).color).not.toBe(original);
	section.dispatchEvent(new Event('pointerover'));
	await new Promise(requestAnimationFrame);
	expect(getComputedStyle(label).color).not.toBe(original);
	section.className = '';
	await vi.waitFor(() => expect(getComputedStyle(label).color).toBe(original));
});

it('keeps the body canvas and text intact while converting independent cards', async () => {
	document.body.style.cssText = 'background:linear-gradient(white, transparent);color:navy';
	const wrapper = document.createElement('main');
	wrapper.style.backgroundColor = 'rgba(255,255,255,.5)';
	document.body.append(wrapper);
	const first = card(wrapper);
	const root = document.documentElement;
	const original = getComputedStyle(root).backgroundColor;
	page.apply(defaults);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	expect(getComputedStyle(first).color).not.toBe('rgb(0, 0, 128)');
	expect(getComputedStyle(wrapper).color).toBe('rgb(0, 0, 128)');
	expect(getComputedStyle(wrapper).backgroundColor).toBe('rgba(255, 255, 255, 0.5)');
	expect(getComputedStyle(root).backgroundColor).toBe(original);
	const late = card(wrapper);
	await vi.waitFor(() => expect(getComputedStyle(late).backgroundColor).toBe(dark));
	document.body.style.background = 'white';
	await vi.waitFor(() => expect(getComputedStyle(wrapper).color).not.toBe('rgb(0, 0, 128)'));
	expect(getComputedStyle(root).backgroundColor).toBe('rgb(23, 24, 28)');
	page.restore();
	expect(getComputedStyle(first).backgroundColor).toBe(white);
	expect(getComputedStyle(document.body).backgroundColor).toBe(white);
});

it('protects inherited text over images and revisits shadow descendants on detach', async () => {
	document.body.style.cssText = 'color:black;background:white';
	const hero = document.createElement('section');
	hero.style.background = 'url("data:,") white';
	const label = document.createElement('span');
	hero.append(label);
	const host = document.createElement('div');
	hero.append(host);
	const shadow = host.attachShadow({ mode: 'open' });
	const first = card(shadow);
	document.body.append(hero);
	page.apply(defaults);
	expect(getComputedStyle(document.body).color).not.toBe('rgb(0, 0, 0)');
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 0)');
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	hero.remove();
	await vi.waitFor(() => expect(shadow.adoptedStyleSheets).toHaveLength(0));
	expect(first.getAttributeNames()).toEqual(['style']);
});

it('does not separate text from a priority-locked surface or translucent group', () => {
	const locked = card(document.body);
	locked.style.setProperty('background-color', 'white', 'important');
	const group = card(document.body);
	group.style.opacity = '.5';
	const nested = card(group);
	const before = [locked, group, nested].map((element) => getComputedStyle(element).color);
	page.apply(defaults);
	for (const [i, element] of [locked, group, nested].entries()) {
		expect(getComputedStyle(element).backgroundColor).toBe(white);
		expect(getComputedStyle(element).color).toBe(before[i]);
	}
});
