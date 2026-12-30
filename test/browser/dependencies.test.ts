import { afterEach, expect, it, vi } from 'vitest';

import { colorReader } from '../../src/adapters/dom/colors';
import { createPage } from '../../src/adapters/dom/page';
import { transitionTargets } from '../../src/adapters/dom/transitions';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const dark = 'rgb(29, 29, 29)';
const red = 'rgb(106, 0, 0)';

function fixture(css: string) {
	const style = document.createElement('style');
	style.textContent = css;
	const container = document.createElement('section');
	const item = document.createElement('article');
	const label = document.createElement('span');
	container.append(item, label);
	document.body.append(style, container);
	page.apply(defaults);
	return { container, item, label };
}

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
});

it('updates sibling and ancestor subjects when a descendant state changes', async () => {
	const { container, item, label } = fixture(`section,span{background:white}
		section:has(article[open]), article[open] + span {background:red}`);
	for (const state of [true, false]) {
		item.toggleAttribute('open', state);
		await vi.waitFor(() => {
			for (const node of [container, label])
				expect(getComputedStyle(node).backgroundColor).toBe(state ? red : dark);
		});
	}
});

it('converts generated text against its own surface and restores the original styles', async () => {
	const { item } = fixture(`article { --ink:black; background:white }
		article::before {content:'badge';color:var(--ink);background:white}
		article.active::before{background:red}
		article::after{content:' ';background:linear-gradient(white,red);color:navy}`);
	const before = () => getComputedStyle(item, '::before');
	expect(before().backgroundColor).toBe(dark);
	expect(colorReader()(before().color)?.color).toEqual([232, 232, 232]);
	expect(getComputedStyle(item, '::after').color).toBe('rgb(0, 0, 128)');
	item.className = 'active';
	await vi.waitFor(() => expect(before().backgroundColor).toBe(red));
	page.restore();
	expect(before().backgroundColor).toBe('rgb(255, 0, 0)');
	expect(before().color).toBe('rgb(0, 0, 0)');
});

it.each(['', 'layer(base) supports(display:grid) screen'])(
	'keeps following selectors outside the import conditions: %s',
	async (condition) => {
		const url = URL.createObjectURL(
			new Blob(['article{background:white}'], { type: 'text/css' })
		);
		try {
			const style = document.createElement('style');
			style.textContent = `@import url("${url}") ${condition}; section{background:red}`;
			const loaded = new Promise((resolve) =>
				style.addEventListener('load', resolve, { once: true })
			);
			const article = document.createElement('article');
			document.body.append(style, article);
			await loaded;
			page.apply(defaults);
			const rules = Array.from(document.adoptedStyleSheets, (sheet) =>
				Array.from(sheet.cssRules)
			).flat();
			const selectors = rules.flatMap((rule) =>
				rule instanceof CSSStyleRule ? [rule.selectorText] : []
			);
			expect(selectors).toContain('section');
			expect(selectors.includes('article')).toBe(!condition);
			expect(getComputedStyle(article).backgroundColor).toBe(dark);
		} finally {
			URL.revokeObjectURL(url);
		}
	}
);

it('resolves readable imported rules after a CSSOM-only edit', async () => {
	const url = URL.createObjectURL(
		new Blob(['article{background:white}article.hot{background:red}'], { type: 'text/css' })
	);
	try {
		const style = document.createElement('style');
		style.textContent = `@layer base; @import url("${url}") layer(base) supports(display:grid) screen;`;
		const loaded = new Promise((resolve) =>
			style.addEventListener('load', resolve, { once: true })
		);
		const item = document.createElement('article');
		document.body.append(style, item);
		await loaded;
		const imported = style.sheet?.cssRules[1];
		if (!(imported instanceof CSSImportRule)) throw new Error('Expected import');
		const rule = imported.styleSheet?.cssRules[0];
		if (!(rule instanceof CSSStyleRule)) throw new Error('Expected imported rule');
		page.apply(defaults);
		const css = Array.from(document.adoptedStyleSheets, (sheet) =>
			Array.from(sheet.cssRules, (entry) => entry.cssText).join('')
		).join('');
		expect(css).toMatch(/@layer base\s*\{\s*@supports [^{]+\{\s*@media screen/);
		expect(css.match(/article\.hot/g)).toHaveLength(1);
		expect(css).not.toContain(url);
		expect(getComputedStyle(item).backgroundColor).toBe(dark);
		item.className = 'hot';
		expect(getComputedStyle(item).backgroundColor).toBe(red);
		item.className = '';
		expect(item.getAttributeNames()).toEqual(['class']);
		rule.style.backgroundColor = 'red';
		await vi.waitFor(() => expect(getComputedStyle(item).backgroundColor).toBe(red));
	} finally {
		URL.revokeObjectURL(url);
	}
});

it('ignores unrelated animations, generated box transitions and missing keyframes', () => {
	const style = document.createElement('style');
	style.textContent = `article, article::before { transition: color 10s,background-color 10s; color:black;background:white }
		article::before {content:'badge'} article.hot {color:blue;background:red} article.hot::before {color:red}`;
	const item = document.createElement('article');
	document.body.append(style, item);
	expect(getComputedStyle(item, '::before').color).toBe('rgb(0, 0, 0)');
	item.animate([{ transform: 'none' }, { transform: 'translateX(30px)' }], 10000);
	item.className = 'hot';
	const targets = transitionTargets(document);
	expect(targets.get(item)).toEqual(
		new Map([
			['color', 'rgb(0, 0, 255)'],
			['background-color', 'rgb(255, 0, 0)'],
		])
	);
	vi.spyOn(KeyframeEffect.prototype, 'getKeyframes').mockReturnValue([]);
	expect(transitionTargets(document).size).toBe(0);
});

it('uses transition targets instead of converting an intermediate display color twice', async () => {
	const { item } = fixture(
		`article {transition:color 60ms,background-color 60ms,border-color 60ms;background:white;color:black;border:1px solid black} article.hot{background:red;color:navy;border-color:olive}`
	);
	const colors = () => {
		const style = getComputedStyle(item);
		return [style.backgroundColor, style.color, style.borderLeftColor];
	};
	await vi.waitFor(() => expect(colors()[0]).toBe(dark));
	item.className = 'hot';
	await vi.waitFor(() => expect(colors()[0]).toBe(red));
	await Promise.all(item.getAnimations().map((animation) => animation.finished));
	const incremental = colors();
	expect(incremental[2]).not.toBe('rgb(128, 128, 0)');
	page.restore();
	await vi.waitFor(() => expect(colors()[0]).toBe('rgb(255, 0, 0)'));
	page.apply(defaults);
	await vi.waitFor(() => expect(colors()).toEqual(incremental));
	expect(getComputedStyle(item).transitionDuration).toContain('0.06s');
});

it('tracks a container resized by an adjacent flex item, not a viewport event', async () => {
	const style = document.createElement('style');
	style.textContent = `main{width:400px;display:flex}aside{width:100px}section{flex:1;container-type:inline-size}article{background:white}@container(width < 200px){article{background:red}}`;
	const main = document.createElement('main');
	const section = document.createElement('section');
	const aside = document.createElement('aside');
	const item = document.createElement('article');
	section.append(item);
	main.append(aside, section);
	document.body.append(style, main);
	const observe = vi.spyOn(ResizeObserver.prototype, 'observe');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(defaults);
	expect(getComputedStyle(item).backgroundColor).toBe(dark);
	writes.mockClear();
	aside.style.width = '300px';
	expect(getComputedStyle(item).backgroundColor).toBe(red);
	await new Promise(requestAnimationFrame);
	expect(observe).not.toHaveBeenCalled();
	expect(writes).not.toHaveBeenCalled();
});
