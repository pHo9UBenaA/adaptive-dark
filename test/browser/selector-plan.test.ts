import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { compileRules } from '../../src/adapters/dom/rule-palette';
import { defaults } from '../../src/domain/palette';
import { renderingPolicy } from '../../src/domain/rendering';

const page = createPage(document);
function fixture(css: string) {
	const style = document.createElement('style');
	style.textContent = css;
	const item = document.createElement('article');
	document.body.append(style, item);
	return item;
}
function plan() {
	return compileRules(
		document,
		new CSSStyleSheet(),
		defaults,
		'data-test',
		document,
		renderingPolicy({})
	);
}
afterEach(() => {
	page.restore();
	document.body.replaceChildren();
});

it('does not schedule readback for definitions without page paint', () => {
	fixture(`@layer base, theme;
 @font-face {font-family:Example;src:local(Example)}
 @font-feature-values Example {@styleset {demo:1}}
 @counter-style example { system: cyclic; symbols: 'a'; }
 @page {margin:0}
 @property --size {syntax:'<length>';initial-value:2px;inherits:false}
 article{color:black;background:white}`);
	expect(plan().corrections?.verify).toBe(false);
});

it('compiles ordinary rules without the font feature constructor on Chrome 126', () => {
	vi.stubGlobal('CSSFontFeatureValuesRule', undefined);
	const row = fixture('article{background:white}');
	page.apply(defaults);
	expect(getComputedStyle(row).backgroundColor).toBe('rgb(29, 29, 29)');
});

it('does not query animation timelines on ordinary insertions with dormant keyframes', async () => {
	const row = fixture('@keyframes fade{to{color:blue}} article{background:white}');
	page.apply(defaults);
	const reads = vi.spyOn(document, 'getAnimations');
	row.append(document.createElement('span'));
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalled();
});

it('tracks paint animation names but ignores transform-only events', () => {
	const item = fixture(`@keyframes fade{to{color:blue}}
 @keyframes shift{to{transform:translateX(1px)}}
 @keyframes fill{to{background-color:white}}
 @keyframes paper{to{background:url(data:,)}}`);
	expect(plan().corrections?.animated).toEqual(new Set(['fade', 'fill', 'paper']));
	page.apply(defaults);
	const reads = vi.spyOn(document, 'getAnimations');
	for (const type of ['animationstart', 'animationend', 'animationcancel']) {
		reads.mockClear();
		item.dispatchEvent(new AnimationEvent(type, { animationName: 'shift' }));
		expect(reads).not.toHaveBeenCalled();
		item.dispatchEvent(new AnimationEvent(type, { animationName: 'fade' }));
		expect(reads).toHaveBeenCalledOnce();
	}
});

it.each(['', '!important'])('retains reset order and priority for all:initial%s', (priority) => {
	const item = fixture(`article{background:red;color:navy}article.reset{all:initial${priority}}`);
	const result = plan();
	expect(result.corrections?.verify).toBe(true);
	const output = new CSSStyleSheet();
	output.replaceSync(result.css);
	const rule = [...output.cssRules].find(
		(entry) => entry instanceof CSSStyleRule && entry.selectorText === 'article.reset'
	);
	if (!(rule instanceof CSSStyleRule)) throw new Error('Missing reset');
	for (const name of ['background-color', 'color']) {
		expect(rule.style.getPropertyValue(name)).toBe('initial');
		expect(rule.style.getPropertyPriority(name)).toBe(priority.slice(1));
	}
	page.apply(defaults);
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(106, 0, 0)');
	item.className = 'reset';
	expect(getComputedStyle(item).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

it('keeps the document canvas out of a shadow plan', () => {
	const item = fixture('body{background:url(data:,)}');
	const shadow = item.attachShadow({ mode: 'open' });
	const result = compileRules(
		document,
		new CSSStyleSheet(),
		defaults,
		'data-local',
		shadow,
		renderingPolicy({})
	);
	expect(result.corrections?.pageImage).toBe(false);
	expect(result.css).not.toContain('html');
	expect(plan().corrections?.pageImage).toBe(true);
});

it('keeps layout-only inline edits out of paint readback and releases obsolete effects', async () => {
	const item = fixture('article{background:white;color:black}');
	item.style.opacity = '.5';
	page.apply(defaults);
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(255, 255, 255)');
	const reads = vi.spyOn(window, 'getComputedStyle');
	item.style.cssText = 'width:40px;background-image:none';
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalledWith(item);
	expect(item.getAttributeNames()).toEqual(['style']);
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(29, 29, 29)');
});

it('keeps isolated inline groups intact through unstyled intermediate descendants', () => {
	const item = fixture('span{color:navy;background:white}');
	item.style.opacity = '.6';
	const bridge = document.createElement('section');
	const label = document.createElement('span');
	bridge.append(label);
	item.append(bridge);
	page.apply(defaults);
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 128)');
	expect(getComputedStyle(label).backgroundColor).toBe('rgb(255, 255, 255)');
});

it('does not reclassify a variable inline surface during an unrelated coverage scan', async () => {
	const item = fixture('.unused{color:var(--ink)}');
	item.style.backgroundColor = 'var(--paper, white)';
	page.apply(defaults);
	const remove = vi.spyOn(item, 'removeAttribute');
	item.dispatchEvent(new Event('pointerover'));
	await new Promise(requestAnimationFrame);
	expect(remove).not.toHaveBeenCalled();
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(29, 29, 29)');
});

it('checks anonymous layers instead of publishing them in a new layer', () => {
	const item = fixture('@layer {article{background:white}}');
	page.apply(defaults);
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(29, 29, 29)');
});

it('keeps selector ink live when only a variable inline surface needs conversion', () => {
	const item = fixture('article{color:navy}article.selected{color:red}');
	item.style.background = 'var(--paper, white)';
	page.apply(defaults);
	const ink = getComputedStyle(item).color;
	item.className = 'selected';
	expect(getComputedStyle(item).color).not.toBe(ink);
	expect(getComputedStyle(item).backgroundColor).toBe('rgb(29, 29, 29)');
});

it('restores author output when a mutation callback cannot publish a new batch', () => {
	const item = fixture('article{background:white}');
	let deliver: MutationCallback | undefined;
	const Native = MutationObserver;
	vi.stubGlobal(
		'MutationObserver',
		class extends Native {
			constructor(callback: MutationCallback) {
				super(callback);
				deliver = callback;
			}
		}
	);
	page.apply(defaults);
	const capture = new Native(() => {});
	capture.observe(item, { attributes: true });
	item.style.backgroundColor = 'red';
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementationOnce(() => {
		throw new Error('publication failed');
	});
	expect(() => deliver?.(capture.takeRecords(), capture)).toThrow('publication failed');
	capture.disconnect();
	expect(item.getAttributeNames()).toEqual(['style']);
	expect(document.adoptedStyleSheets).toHaveLength(0);
});
