import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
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
	expect(before().color).toBe('rgb(232, 232, 232)');
	expect(getComputedStyle(item, '::after').color).toBe('rgb(0, 0, 128)');
	item.className = 'active';
	await vi.waitFor(() => expect(before().backgroundColor).toBe(red));
	page.restore();
	expect(before().backgroundColor).toBe('rgb(255, 0, 0)');
	expect(before().color).toBe('rgb(0, 0, 0)');
});

it('resolves readable imported rules after a CSSOM-only edit', async () => {
	const url = URL.createObjectURL(new Blob(['article{background:white}'], { type: 'text/css' }));
	try {
		const style = document.createElement('style');
		style.textContent = `@import url("${url}");`;
		const loaded = new Promise((resolve) =>
			style.addEventListener('load', resolve, { once: true })
		);
		const item = document.createElement('article');
		document.body.append(style, item);
		await loaded;
		const imported = style.sheet?.cssRules[0];
		if (!(imported instanceof CSSImportRule)) throw new Error('Expected import');
		const rule = imported.styleSheet?.cssRules[0];
		if (!(rule instanceof CSSStyleRule)) throw new Error('Expected imported rule');
		page.apply(defaults);
		expect(getComputedStyle(item).backgroundColor).toBe(dark);
		rule.style.backgroundColor = 'red';
		await vi.waitFor(() => expect(getComputedStyle(item).backgroundColor).toBe(red));
	} finally {
		URL.revokeObjectURL(url);
	}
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
	page.apply(defaults);
	expect(getComputedStyle(item).backgroundColor).toBe(dark);
	aside.style.width = '300px';
	await vi.waitFor(() => expect(getComputedStyle(item).backgroundColor).toBe(red));
});
