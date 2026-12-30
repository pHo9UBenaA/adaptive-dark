import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const base = { ...defaults, additionalCorrections: false };
const fixed = { ...base, colorStrategy: 'fixed' } as const;
const palette = { ...base, colorStrategy: 'palette' } as const;
function fixture(css: string) {
	const style = document.createElement('style');
	style.textContent = css;
	const row = document.createElement('div');
	const badge = document.createElement('span');
	badge.style.backgroundColor = 'white';
	document.body.append(style, row, badge);
	return { style, row, badge };
}
const fill = (element: Element) => getComputedStyle(element).backgroundColor;
afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	vi.useRealTimers();
});

it('keeps fixed CSS independent of site CSS, controls and DOM size', async () => {
	vi.useFakeTimers();
	const { row, style, badge } = fixture('button{background:white;color:black}');
	const button = document.createElement('button');
	const link = document.createElement('a');
	link.href = '#anchor';
	row.append(button, link);
	if (!style.sheet) throw new Error('No stylesheet');
	const sources = vi.spyOn(style.sheet, 'cssRules', 'get');
	const reads = vi.spyOn(window, 'getComputedStyle');
	const scan = vi.spyOn(document, 'querySelectorAll');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(fixed);
	const refresh = vi.fn();
	page.watchTheme(refresh, 'fixed');
	row.append(button.cloneNode(), document.createElement('span'));
	await Promise.resolve();
	vi.advanceTimersByTime(1000);
	expect(sources).not.toHaveBeenCalled();
	expect(scan).not.toHaveBeenCalled();
	expect(reads).not.toHaveBeenCalled();
	expect(writes).toHaveBeenCalledOnce();
	expect(refresh).not.toHaveBeenCalled();
	expect(fill(document.body)).toBe('rgb(15, 15, 15)');
	expect(fill(row)).toBe('rgba(0, 0, 0, 0)');
	expect(fill(badge)).toBe('rgb(255, 255, 255)');
	const normal = fill(button);
	expect(normal).not.toBe('rgb(255, 255, 255)');
	button.setAttribute('aria-pressed', 'true');
	expect(fill(button)).not.toBe(normal);
	expect(getComputedStyle(link).color).not.toBe(getComputedStyle(button).color);
	page.restore();
	expect(fill(button)).toBe('rgb(255, 255, 255)');
});

it('maps readable selector paints to a common palette without accent inference', () => {
	const { row } = fixture(
		'div{background:red;color:blue;border:1px solid red}div.alt{background:green;color:orange} div.clear{background:transparent;color:transparent}'
	);
	const button = document.createElement('button');
	document.body.append(button);
	const reads = vi.spyOn(window, 'getComputedStyle');
	page.apply(palette);
	expect(reads).not.toHaveBeenCalledWith(button);
	const style = getComputedStyle(row);
	expect(style.backgroundColor).toBe('rgb(29, 29, 29)');
	expect(style.color).toBe('rgb(232, 232, 232)');
	expect(style.borderLeftColor).not.toBe('rgb(255, 0, 0)');
	row.className = 'alt';
	expect(fill(row)).toBe('rgb(29, 29, 29)');
	expect(style.color).toBe('rgb(232, 232, 232)');
	row.className = 'clear';
	expect(fill(row)).toBe('rgba(0, 0, 0, 0)');
	expect(style.color).toBe('rgba(0, 0, 0, 0)');
});

it.each([fixed, palette, { ...base, colorStrategy: 'adaptive' } as const])(
	'switches corrections independently of $colorStrategy',
	async (settings) => {
		const { badge, row } = fixture('div{background:white}');
		page.apply({ ...settings, additionalCorrections: true });
		expect(fill(badge)).toBe('rgb(29, 29, 29)');
		row.dispatchEvent(new Event('pointerover'));
		page.apply(settings);
		await new Promise(requestAnimationFrame);
		expect(fill(badge)).toBe('rgb(255, 255, 255)');
		expect(document.adoptedStyleSheets).toHaveLength(1);
	}
);

it('tracks stylesheet and open scope changes without starting correction checks', async () => {
	const { row } = fixture('div{background:white}');
	page.apply(base);
	const style = document.createElement('style');
	style.textContent = 'div{background:red}';
	document.body.append(style);
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(106, 0, 0)');
	const host = document.createElement('aside');
	const shadow = host.attachShadow({ mode: 'open' });
	const inner = document.createElement('div');
	shadow.append(style.cloneNode(true), inner);
	row.append(host, 'label');
	await Promise.resolve();
	expect(fill(inner)).toBe('rgb(106, 0, 0)');
	host.remove();
	await Promise.resolve();
	expect(shadow.adoptedStyleSheets).toHaveLength(0);
	style.remove();
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(29, 29, 29)');
});

it('leaves no correction work running after switching to base rules alone', async () => {
	vi.useFakeTimers();
	const { row, badge, style } = fixture('div{background:red}.unused{color:var(--ink)}');
	page.apply(defaults);
	expect(fill(badge)).toBe('rgb(29, 29, 29)');
	row.dispatchEvent(new Event('pointerover'));
	const reads = vi.spyOn(window, 'getComputedStyle');
	const animations = vi.spyOn(document, 'getAnimations');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(base);
	badge.style.color = 'navy';
	row.dispatchEvent(new Event('pointerover'));
	await Promise.resolve();
	vi.advanceTimersByTime(500);
	expect(animations).not.toHaveBeenCalled();
	expect(reads).not.toHaveBeenCalledWith(badge);
	expect(writes).toHaveBeenCalledOnce();
	expect(badge.getAttributeNames()).toEqual(['style']);
	expect(fill(badge)).toBe('rgb(255, 255, 255)');
	expect(fill(row)).toBe('rgb(106, 0, 0)');
	style.textContent = 'div{background:white}';
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(29, 29, 29)');
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
});
