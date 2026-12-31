import { afterEach, expect, it, vi } from 'vitest';

import { createPainter } from '../../src/adapters/dom/corrections/paint';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';
import { black } from '../../src/domain/rendering';

const page = createPage(document);

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	document.body.removeAttribute('style');
	document.documentElement.removeAttribute('style');
});

it('emits only visible generated boxes with their own paint', () => {
	const paint = createPainter(defaults, undefined);
	const row = document.createElement('article');
	const style = document.createElement('style');
	document.body.append(style, row);
	const rule = () => paint(row, black, { generated: true }).rule;
	expect(rule()).toBe(paint(row, black).rule);
	expect(rule()).not.toContain('color-scheme');
	style.textContent = `article::before{content:none;background:white}article::after{content:'badge';background:red}`;
	expect(rule()).not.toContain('::before');
	expect(rule()).toContain('&::after{background-color:rgb(117 0 0');
	row.style.opacity = '0.5';
	expect(rule()).not.toContain('::after');
});

it('bounds light gradient contrast by the brightest channel of each transformed stop', () => {
	const paint = createPainter(defaults, undefined);
	const row = document.createElement('article');
	document.body.append(row);
	row.style.backgroundImage = 'linear-gradient(white, rgb(160,160,160))';
	const result = paint(row, black);
	expect(result.background).toEqual([45, 48, 58]);
	row.style.backgroundBlendMode = 'screen';
	expect(paint(row, black).background).toBe('unknown');
});

it('shares plain rows, not their elevated or bordered variants', () => {
	const paint = createPainter(defaults, undefined);
	const row = document.createElement('div');
	row.style.backgroundColor = 'white';
	document.body.append(row);
	const plain = paint(row, black);
	expect(paint(row, black)).toBe(plain);
	row.setAttribute('role', 'dialog');
	expect(paint(row, black).background).not.toEqual(plain.background);
	row.removeAttribute('role');
	row.style.borderLeft = '1px solid black';
	const bordered = paint(row, black);
	expect(bordered.rule).toContain('border-left-color');
	expect(bordered.rule).not.toContain('border-top-color');
	row.style.borderLeftColor = 'red';
	expect(paint(row, black).rule).not.toBe(bordered.rule);
	row.style.border = 'none';
	document.body.style.backgroundColor = 'white';
	expect(paint(document.body, black).background).toEqual([23, 24, 28]);
});

it('tints only neutral surfaces and composites against the actual parent', () => {
	const paint = createPainter(defaults, [20, 90, 250]);
	const plain = createPainter(defaults, undefined);
	const row = document.createElement('div');
	document.body.append(row);
	row.style.backgroundColor = 'rgb(255,243,255)';
	expect(paint(row, black)).toEqual(plain(row, black));
	row.style.backgroundColor = 'rgb(255,244,255)';
	expect(paint(row, black)).not.toEqual(plain(row, black));
	row.style.backgroundColor = 'rgba(255,255,255,.5)';
	expect(plain(row, black).background).toEqual([18, 19, 24]);
	expect(plain(row, [101, 101, 101]).background).toEqual([68, 70, 74]);
});

it('leaves media, metadata and their descendants free of extension attributes', () => {
	const nodes = [
		'img',
		'video',
		'canvas',
		'svg',
		'iframe',
		'object',
		'embed',
		'picture',
		'script',
		'style',
		'link',
		'meta',
	].map((tag) => document.createElement(tag));
	const nested = document.createElement('span');
	nodes.find((node) => node.localName === 'object')?.append(nested);
	document.body.append(...nodes);
	const head = document.head.getAttributeNames();
	page.apply(defaults);
	expect(document.head.getAttributeNames()).toEqual(head);
	for (const node of [...nodes, nested])
		expect(node.getAttributeNames(), node.localName).toEqual([]);
});

it('protects masked, blended and priority-locked foregrounds independently', () => {
	for (const css of [
		'mask-image:linear-gradient(white,black)',
		'mix-blend-mode:multiply',
		'color:navy!important',
	]) {
		const card = document.createElement('article');
		card.style.cssText = `background:white;${css}`;
		document.body.append(card);
	}
	page.apply(defaults);
	for (const card of document.querySelectorAll('article'))
		expect(getComputedStyle(card).backgroundColor).toBe('rgb(255, 255, 255)');
});

it('withdraws a losing pair without disabling independently painted descendants', () => {
	const styles = document.createElement('style');
	styles.textContent = `@layer brand {
		article {background-color:white!important}
		aside {color:navy!important}
	}
	article,aside,section {background:white;color:black}`;
	const locked = document.createElement('article');
	const label = document.createElement('span');
	const child = document.createElement('section');
	locked.append(label, child);
	const aside = document.createElement('aside');
	document.body.append(styles, locked, aside);
	page.apply(defaults);
	expect(getComputedStyle(locked).backgroundColor).toBe('rgb(255, 255, 255)');
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 0)');
	expect(getComputedStyle(aside).color).toBe('rgb(0, 0, 128)');
	expect(getComputedStyle(aside).backgroundColor).toBe('rgb(255, 255, 255)');
	expect(getComputedStyle(child).backgroundColor).toBe('rgb(35, 38, 47)');
});

it('publishes distinct inline paints together and skips unchanged batches', async () => {
	vi.useFakeTimers();
	try {
		const cards = ['red', 'blue', 'white'].map((color) => {
			const card = document.createElement('article');
			card.style.background = color;
			document.body.append(card);
			return card;
		});
		const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
		const inserts = vi.spyOn(CSSStyleSheet.prototype, 'insertRule');
		page.apply(defaults);
		expect(writes.mock.calls.length).toBeLessThanOrEqual(2);
		expect(inserts).not.toHaveBeenCalled();
		expect(new Set(cards.map((card) => getComputedStyle(card).backgroundColor)).size).toBe(3);
		writes.mockClear();
		for (const card of cards) card.style.background = 'orange';
		await Promise.resolve();
		vi.advanceTimersByTime(40);
		expect(writes).toHaveBeenCalledOnce();
		for (const card of cards) card.style.width = '42px';
		await Promise.resolve();
		vi.advanceTimersByTime(40);
		expect(writes).toHaveBeenCalledOnce();
		expect(inserts).not.toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});

it('discards the sheet and all bindings on a failed batch publication', () => {
	const original = [...document.adoptedStyleSheets];
	document.body.style.background = 'orange';
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementationOnce(() => {
		throw new Error('publication failed');
	});
	expect(() => page.apply(defaults)).toThrow('publication failed');
	expect(document.adoptedStyleSheets).toEqual(original);
	expect(
		document.documentElement.getAttributeNames().some((name) => name.startsWith('data-ad-'))
	).toBe(false);
});
