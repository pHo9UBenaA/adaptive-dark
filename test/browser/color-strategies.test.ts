import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const base = { ...defaults, additionalCorrections: false };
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
