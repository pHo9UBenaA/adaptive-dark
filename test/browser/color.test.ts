import { it, expect } from 'vitest';

import { colorReader } from '../../src/adapters/dom/colors';
import { createPage } from '../../src/adapters/dom/page';
import { defaults, contrast } from '../../src/domain/palette';

it('decodes ordinary CSS colors without a canvas and reuses wide-gamut samples', () => {
	const read = colorReader();
	const first = read('rgb(12, 24, 36)');
	expect(first).toEqual({ color: [12, 24, 36], alpha: 1 });
	expect(read('rgb(12, 24, 36)')).toBe(first);
	expect(read('prefix rgb(12, 24, 36)')).toBeUndefined();
	expect(read('rgb(12, 24, 36) invalid')).toBeUndefined();
	expect(read('oklch(50% .2 25)')).toBe(read('oklch(50% .2 25)'));
});

it('maps CSS colors to sRGB and rejects fully transparent or invalid tokens', () => {
	const read = colorReader();
	expect(read('rgba(1, 2, 3, 0.2)')).toEqual({ color: [1, 2, 3], alpha: 0.2 });
	expect(read('color(srgb 0.2 0.4 0.6)')).toEqual({ color: [51, 102, 153], alpha: 1 });
	expect(read('color(srgb 1 0 0 / 0)')).toBeUndefined();
	expect(read('not-a-color')).toBeUndefined();
});

it('keeps the same OKLab channels when opacity is too low for 8-bit premultiplication', () => {
	const read = colorReader();
	const color = read('oklab(0.93 0 0)')?.color;
	for (const alpha of [0.001, 0.1, 0.5, 1]) {
		expect(read(`oklab(0.93 0 0 / ${alpha})`)).toEqual({ color, alpha });
	}
	expect(read('oklab(0.93 0 0 / 0)')).toBeUndefined();
	expect(read('prefix oklab(0.93 0 0 / 0.1)')).toBeUndefined();
	expect(read('oklab(0.93 0 0 / 0.1) invalid')).toBeUndefined();
});

it('tints neutrals from repeated action colors without tinting OLED black', () => {
	const page = createPage(document);
	const root = document.documentElement;
	const link = document.createElement('a');
	link.href = '/';
	link.style.color = 'rgb(40, 100, 240)';
	const button = document.createElement('button');
	button.style.backgroundColor = link.style.color;
	const plain = document.createElement('button');
	plain.style.backgroundColor = 'transparent';
	const card = document.createElement('section');
	card.style.backgroundColor = 'rgba(255, 255, 255, 0.5)';
	document.body.append(link, button, plain, card);
	try {
		root.style.backgroundColor = 'white';
		expect(page.dark()).toBe(false);
		root.style.removeProperty('background-color');
		root.style.colorScheme = 'dark';
		expect(page.dark()).toBe(true);
		root.style.removeProperty('color-scheme');
		page.apply(defaults);
		expect(getComputedStyle(root).backgroundColor).toBe('rgb(24, 26, 34)');
		expect(getComputedStyle(card).backgroundColor).toBe('rgba(35, 40, 53, 0.5)');
		page.apply({ ...defaults, oled: true });
		expect(getComputedStyle(root).backgroundColor).toBe('rgb(0, 0, 0)');
	} finally {
		page.restore();
		root.removeAttribute('style');
		document.body.replaceChildren();
	}
});

it('uses native wide gamut conversion and separates elevated surfaces from cards', () => {
	const page = createPage(document);
	const card = document.createElement('article');
	const modal = document.createElement('dialog');
	card.style.cssText = 'background:oklch(100% 0 0);color:color(srgb 0 0 0)';
	modal.style.background = 'white';
	document.body.append(card, modal);
	try {
		page.apply(defaults);
		expect(getComputedStyle(card).backgroundColor).toBe('rgb(35, 38, 47)');
		expect(getComputedStyle(card).color).not.toContain('color(');
		expect(getComputedStyle(modal).backgroundColor).not.toBe(
			getComputedStyle(card).backgroundColor
		);
	} finally {
		page.restore();
		card.remove();
		modal.remove();
	}
});

it('agrees with browser linear-light conversion across the sRGB transfer curve', () => {
	const sample = document.createElement('span');
	document.body.append(sample);
	try {
		for (const n of [0, 1, 10, 11, 24, 64, 127, 192, 254, 255]) {
			sample.style.color = `color(from rgb(${n} ${n} ${n}) srgb-linear r g b)`;
			const red = Number(getComputedStyle(sample).color.split(' ')[1]);
			expect(contrast([n, n, n], [0, 0, 0])).toBeCloseTo(1 + red * 20, 4);
		}
	} finally {
		sample.remove();
	}
});
