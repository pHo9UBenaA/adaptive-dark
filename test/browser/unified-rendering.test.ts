import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const dark = 'rgb(35, 38, 47)';
const red = 'rgb(117, 0, 0)';

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	document.body.removeAttribute('style');
});

it.each([
	['group', '<aside style="opacity:.5"><span style="background:white">label</span></aside>'],
	['dialog', '<dialog style="background:white"></dialog>'],
	['animation', '<aside style="animation:pulse 1s paused"></aside>'],
	['gradient', '<aside style="background:linear-gradient(white,ivory)"></aside>'],
	['reset', '<style>aside{all:initial;background:red}</style><aside></aside>'],
	[
		'priority',
		'<style>@layer controls{aside{background:white!important}}</style><aside></aside>',
	],
	['nested', '<style>aside{& span{background:white}}</style><aside><span></span></aside>'],
	['image', '<aside style="background:url(data:,) white"><span>label</span></aside>'],
])('does not suspend or replace the base for a %s exception', async (_, markup) => {
	const style = document.createElement('style');
	style.textContent =
		'article{background:white}main:has(.picked) article{background:red}@keyframes pulse{from{background-color:white}to{background-color:red}}';
	const main = document.createElement('main');
	const button = document.createElement('button');
	const row = document.createElement('article');
	main.append(button, row);
	document.body.append(style, main);
	const template = document.createElement('template');
	template.innerHTML = markup;
	document.body.append(template.content);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const disabled = vi.spyOn(StyleSheet.prototype, 'disabled', 'set');
	page.apply(defaults);
	expect(getComputedStyle(row).backgroundColor).toBe(dark);
	expect(writes.mock.calls.length).toBeLessThanOrEqual(2);
	expect(disabled).not.toHaveBeenCalled();
	writes.mockClear();
	button.className = 'picked';
	expect(getComputedStyle(row).backgroundColor).toBe(red);
	await new Promise(requestAnimationFrame);
	expect(writes).not.toHaveBeenCalled();
	expect(row.getAttributeNames()).toEqual([]);
	page.restore();
	expect(getComputedStyle(row).backgroundColor).toBe('rgb(255, 0, 0)');
});

it('does not materialize inline declarations for ordinary selector-only rows', () => {
	const row = document.createElement('article');
	const style = document.createElement('style');
	style.textContent = 'article{background:white;color:black}';
	document.body.append(style, row);
	const inline = vi.spyOn(row, 'style', 'get');
	page.apply(defaults);
	expect(inline).not.toHaveBeenCalled();
	expect(getComputedStyle(row).backgroundColor).toBe(dark);
});

it('releases CSS gradient corrections when a state selector removes the image', async () => {
	const row = document.createElement('article');
	const style = document.createElement('style');
	style.textContent =
		'article{background:white}article.paper{background:linear-gradient(white,ivory)}';
	row.className = 'paper';
	document.body.append(style, row);
	page.apply(defaults);
	expect(getComputedStyle(row).backgroundImage).toContain('rgb(35, 38, 47)');
	row.className = '';
	await Promise.resolve();
	await new Promise(requestAnimationFrame);
	expect(getComputedStyle(row).backgroundImage).toBe('none');
	expect(getComputedStyle(row).backgroundColor).toBe(dark);
});

it('transfers inline ownership between roots regardless of observer order', async () => {
	const host = document.createElement('div');
	const shadow = host.attachShadow({ mode: 'open' });
	const card = document.createElement('span');
	card.style.backgroundColor = 'white';
	document.body.append(host, card);
	page.apply(defaults);
	for (const root of [shadow, document.body, shadow]) {
		root.append(card);
		await Promise.resolve();
		expect(getComputedStyle(card).backgroundColor).toBe(dark);
		expect(card.getAttributeNames()).toHaveLength(2);
	}
	card.style.backgroundColor = 'red';
	card.remove();
	await Promise.resolve();
	expect(card.getAttributeNames()).toEqual(['style']);
});

it('samples the original document palette once, not after each root is painted', async () => {
	const style = document.createElement('style');
	style.textContent = 'button{background:blue} article{background:white}';
	const article = document.createElement('article');
	document.body.append(
		style,
		article,
		document.createElement('button'),
		document.createElement('button')
	);
	const host = document.createElement('div');
	const shadow = host.attachShadow({ mode: 'open' });
	const inner = document.createElement('article');
	shadow.append(style.cloneNode(true), inner);
	document.body.append(host);
	const queries = vi.spyOn(document, 'querySelectorAll');
	page.apply({ ...defaults, additionalCorrections: false });
	const scans = () => queries.mock.calls.filter(([selector]) => selector.includes('a[href]'));
	expect(scans()).toHaveLength(1);
	expect(getComputedStyle(inner).backgroundColor).toBe(getComputedStyle(article).backgroundColor);
	const another = document.createElement('aside');
	another.attachShadow({ mode: 'open' });
	shadow.append(another);
	await Promise.resolve();
	another.remove();
	await Promise.resolve();
	expect(shadow.adoptedStyleSheets).toHaveLength(1);
	expect(scans()).toHaveLength(1);
});

it('never copies document keyframes into a shadow with its own definition', () => {
	const host = document.createElement('div');
	const shadow = host.attachShadow({ mode: 'open' });
	const style = document.createElement('style');
	style.textContent =
		'@keyframes pulse{from{background-color:white}to{background-color:red}} article{animation:pulse 1s infinite paused}';
	const local = document.createElement('style');
	local.textContent = style.textContent.replace('white', 'blue');
	const card = document.createElement('article');
	shadow.append(local, card);
	document.body.append(style, host, document.createElement('article'));
	const timelines = vi.spyOn(document, 'getAnimations');
	page.apply(defaults);
	expect(getComputedStyle(card).backgroundColor).toBe('rgb(0, 0, 255)');
	expect(timelines).toHaveBeenCalledOnce();
});

it('keeps the document and an open shadow independently responsive', async () => {
	const style = document.createElement('style');
	style.textContent = 'article{background:white}article.hot{background:red}';
	const row = document.createElement('article');
	const host = document.createElement('aside');
	document.body.append(style, row, host);
	const shadow = host.attachShadow({ mode: 'open' });
	const local = document.createElement('article');
	const extra = document.createElement('style');
	extra.textContent = 'aside{background:rgba(255,255,255,.9)}';
	const aside = document.createElement('aside');
	shadow.append(style.cloneNode(true), extra, local, aside);
	page.apply(defaults);
	expect(getComputedStyle(aside).backgroundColor).toBe('rgba(35, 38, 47, 0.9)');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	for (const item of [row, local]) {
		expect(getComputedStyle(item).backgroundColor).toBe(dark);
		item.className = 'hot';
		expect(getComputedStyle(item).backgroundColor).toBe(red);
	}
	host.remove();
	await Promise.resolve();
	expect(shadow.adoptedStyleSheets).toHaveLength(0);
	expect(writes).not.toHaveBeenCalled();
});
