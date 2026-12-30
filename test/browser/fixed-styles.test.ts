import { afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { createPage } from '../../src/adapters/dom/page';
import { defaults, type RGB } from '../../src/domain/palette';
import { fixedColors, sharedColors } from '../../src/domain/rendering';

const page = createPage(document);
const colors = fixedColors(defaults);
const transparent = 'rgba(0, 0, 0, 0)';
const rgb = (color: RGB) => `rgb(${color.join(', ')})`;
const fixed = { ...defaults, colorStrategy: 'fixed', additionalCorrections: false } as const;
function element(selector: string) {
	const node = document.querySelector(selector);
	if (!(node instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
	return node;
}
const style = (selector: string, pseudo?: string) => getComputedStyle(element(selector), pseudo);
const fill = (selector: string) => style(selector).backgroundColor;
function fixture(markup: string) {
	const template = document.createElement('template');
	template.innerHTML = markup;
	document.body.append(template.content);
}
afterEach(() => {
	page.restore();
	document.body.replaceChildren();
});

it.each([false, true])(
	'keeps only meaningful layout surfaces opaque (corrections: %s)',
	(additionalCorrections) => {
		fixture(`<header>Site</header><nav>Links</nav><aside>More</aside><footer>End</footer>
	<main><article><header>Title</header><section><div><p>Text</p></div></section><footer>Source</footer></article></main>
	<div role="main"></div><div role="article"></div><div role="complementary"></div><div role="banner"></div><div role="contentinfo"></div><div role="navigation"></div>
	<div role="dialog"><div role="button">Save</div></div><div role="alertdialog"></div><div role="menu"></div><div role="listbox"></div><div role="tooltip"></div><div popover></div>`);
		page.apply({ ...fixed, additionalCorrections });
		for (const selector of [
			'body > header',
			'body > footer',
			'nav',
			'aside',
			'[role=navigation]',
			'[role=complementary]',
			'[role=banner]',
			'[role=contentinfo]',
		])
			expect(fill(selector), selector).toBe(rgb(colors.navigation));
		for (const selector of ['main', '[role=main]'])
			expect(fill(selector)).toBe(rgb(colors.surface));
		for (const selector of ['article', '[role=article]'])
			expect(fill(selector)).toBe(rgb(colors.container));
		for (const selector of ['article header', 'article footer', 'section', 'article div', 'p'])
			expect(fill(selector), selector).toBe(transparent);
		for (const selector of [
			'[role=dialog]',
			'[role=alertdialog]',
			'[role=menu]',
			'[role=listbox]',
			'[role=tooltip]',
			'[popover]',
		])
			expect(fill(selector), selector).toBe(rgb(colors.raised));
		expect(fill('[role=button]')).toBe(rgb(colors.control));
	}
);

it('preserves row selection through transparent cells and restores author colors', () => {
	fixture(`<style>td, [role=cell]{background:white;color:black}</style><table><thead><tr><th>Header</th></tr></thead><tbody><tr aria-selected="true"><td>Selected</td></tr></tbody></table>
	<div role="table"><div role="columnheader"></div><div role="row"><div role="cell"></div></div></div>`);
	page.apply(fixed);
	for (const selector of ['table', '[role=table]'])
		expect(fill(selector)).toBe(rgb(colors.surface));
	for (const selector of ['thead', 'th', '[role=columnheader]'])
		expect(fill(selector)).toBe(rgb(colors.container));
	for (const selector of ['tbody', 'td', '[role=row]', '[role=cell]'])
		expect(fill(selector)).toBe(transparent);
	expect(fill('tbody tr')).toBe(rgb(colors.selected));
	element('tbody tr').setAttribute('aria-selected', 'false');
	expect(fill('tbody tr')).toBe(transparent);
	page.restore();
	expect(fill('td')).toBe('rgb(255, 255, 255)');
});

it('separates text controls from native pickers and applies text roles', () => {
	fixture(`<input placeholder="Name"><input type="checkbox"><input type="radio"><input type="range"><input type="color"><input type="image"><select></select><textarea></textarea>
	<div role="textbox"></div><div role="combobox"></div><div contenteditable="true"></div>
	<pre><code>Code</code></pre><kbd>K</kbd><samp>output</samp><blockquote>Quote</blockquote><small>Note</small><mark>Match</mark><span role="link">Go</span><hr>`);
	page.apply(fixed);
	for (const selector of [
		'input:not([type])',
		'textarea',
		'select',
		'[role=textbox]',
		'[role=combobox]',
		'[contenteditable]',
	]) {
		expect(fill(selector), selector).toBe(rgb(colors.control));
		expect(style(selector).borderTopColor).toBe(rgb(colors.border));
	}
	for (const type of ['checkbox', 'radio', 'range', 'color', 'image'])
		expect(fill(`input[type=${type}]`)).not.toBe(rgb(colors.control));
	for (const type of ['checkbox', 'radio', 'range'])
		expect(style(`input[type=${type}]`).accentColor).toBe(rgb(colors.link));
	for (const selector of ['pre', 'code', 'kbd', 'samp', 'blockquote'])
		expect(fill(selector)).toBe(rgb(colors.container));
	expect(style('hr').borderTopColor).toBe(rgb(colors.border));
	expect(style('small').color).toBe(rgb(colors.muted));
	expect(style('[role=link]').color).toBe(rgb(colors.link));
	expect(fill('mark')).toBe(rgb(colors.link));
	expect(style('mark').color).toBe(rgb(colors.page));
});

it('distinguishes hover, active, keyboard focus and persistent selection', async () => {
	fixture('<button>Open</button><div role="tab" tabindex="0" aria-selected="true">Inbox</div>');
	page.apply(fixed);
	const button = element('button');
	const tab = element('[role=tab]');
	let active = '';
	button.addEventListener('mousedown', () => {
		active = fill('button');
	});
	await userEvent.hover(button);
	expect(fill('button')).toBe(rgb(colors.hover));
	await userEvent.click(button);
	expect(active).toBe(rgb(colors.active));
	await userEvent.tab();
	expect(tab.matches(':focus-visible')).toBe(true);
	expect(getComputedStyle(tab).outlineColor).toBe(rgb(colors.link));
	expect(parseFloat(getComputedStyle(tab).outlineOffset)).toBeGreaterThan(0);
	await userEvent.hover(tab);
	expect(fill('[role=tab]')).toBe(rgb(colors.selected));
});

it('retains the shared link ink for selector mode without an author color', () => {
	fixture('<a href="#">Example</a>');
	page.apply({ ...fixed, colorStrategy: 'palette' });
	expect(style('a').color).toBe(rgb(sharedColors(defaults).link));
});

it('updates ARIA feedback without another publication or changing layout', () => {
	fixture(
		'<div role="tab" tabindex="0">Tab</div><button disabled>Off</button><div role="option">Choice</div>'
	);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(fixed);
	const tab = element('[role=tab]');
	const size = tab.getBoundingClientRect().height;
	for (const state of ['aria-pressed', 'aria-selected', 'aria-current', 'aria-checked']) {
		tab.setAttribute(state, state === 'aria-current' ? 'page' : 'true');
		expect(fill('[role=tab]')).toBe(rgb(colors.selected));
		expect(style('[role=tab]').outlineStyle).toBe('solid');
		tab.setAttribute(state, 'false');
		expect(fill('[role=tab]')).toBe(transparent);
	}
	tab.setAttribute('aria-current', '');
	expect(fill('[role=tab]')).toBe(transparent);
	tab.setAttribute('aria-disabled', 'true');
	expect(style('[role=tab]').color).toBe(rgb(colors.muted));
	expect(style('button').color).toBe(rgb(colors.muted));
	expect(tab.getBoundingClientRect().height).toBe(size);
	expect(writes).toHaveBeenCalledOnce();
});

it('does not accept dark highlight ink on unrelated dark surfaces during verification', () => {
	fixture(
		'<style>span{color:rgb(15,15,15)}</style><article><span>Text</span><mark>Match</mark></article>'
	);
	page.apply({ ...fixed, additionalCorrections: true });
	expect(style('span').color).not.toBe(rgb(colors.page));
	expect(style('mark').color).toBe(rgb(colors.page));
	expect(fill('mark')).toBe(rgb(colors.link));
});

it('styles named pseudo-elements without repainting arbitrary generated boxes', () => {
	fixture(
		`<style>button::before,main::after,div::before{content:'';background:red;mask-image:linear-gradient(white,transparent)}ul li::marker{color:red}</style><main><div></div><button>Close</button><input placeholder="Hint"><ul><li>Item</li></ul></main><dialog>Modal</dialog>`
	);
	page.apply(fixed);
	for (const [selector, pseudo] of [
		['button', '::before'],
		['main', '::after'],
		['div', '::before'],
	] as const)
		expect(style(selector, pseudo).backgroundColor).toBe('rgb(255, 0, 0)');
	expect(style('input', '::placeholder').color).toBe(rgb(colors.muted));
	expect(style('li', '::marker').color).toBe(style('li').color);
	expect(style('main', '::selection').backgroundColor).toBe(rgb(colors.link));
	expect(style('main', '::selection').color).toBe(rgb(colors.page));
	const dialog = element('dialog');
	if (!(dialog instanceof HTMLDialogElement)) throw new Error('Missing dialog');
	dialog.showModal();
	expect(style('dialog', '::backdrop').backgroundColor).toBe('rgba(0, 0, 0, 0.6)');
	dialog.close();
});
