import { afterEach, expect, it, vi } from 'vitest';

import { colorReader } from '../../src/adapters/dom/colors';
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

it('does not recolor an opaque palette variable a second time during correction', () => {
	const { row } = fixture(
		'div {background:var(--panel);--panel:white} section {background:white}'
	);
	const literal = document.createElement('section');
	document.body.append(literal);
	page.apply({ ...palette, additionalCorrections: true });
	const read = colorReader();
	expect(read(fill(row))?.color).toEqual(read(fill(literal))?.color);
});

it.each(['fixed', 'palette', 'adaptive'] as const)(
	'uses the Astro Docs canvas and panel colors with %s rendering',
	(colorStrategy) => {
		fixture('body {background:white} main {background:var(--panel);--panel:white}');
		const panel = document.createElement('main');
		document.body.append(panel);
		for (const additionalCorrections of [false, true]) {
			page.apply({ ...defaults, colorStrategy, additionalCorrections });
			const read = colorReader();
			expect(read(fill(document.body))?.color).toEqual([23, 24, 28]);
			expect(read(fill(panel))?.color).toEqual([35, 38, 47]);
			page.restore();
			expect(fill(panel)).toBe('rgb(255, 255, 255)');
		}
	}
);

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
	expect(fill(document.body)).toBe('rgb(23, 24, 28)');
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

it('tracks silent form state without polling CSS and resumes hidden corrections', async () => {
	vi.useFakeTimers();
	const { style, row } = fixture('label{background:white}label:has(:checked){background:red}');
	const label = document.createElement('label');
	const input = document.createElement('input');
	input.type = 'checkbox';
	label.append(input);
	row.append(label);
	if (!style.sheet) throw new Error('No stylesheet');
	const reads = vi.spyOn(style.sheet, 'cssRules', 'get');
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
	page.apply({ ...fixed, additionalCorrections: true });
	expect(fill(label)).toBe('rgb(35, 38, 47)');
	input.checked = true;
	vi.advanceTimersByTime(500);
	expect(fill(label)).toBe('rgb(117, 0, 0)');
	hidden.mockReturnValue(true);
	document.dispatchEvent(new Event('visibilitychange'));
	input.checked = false;
	label.className = 'edited';
	await Promise.resolve();
	const scan = vi.spyOn(document, 'querySelectorAll');
	vi.advanceTimersByTime(500);
	expect(scan).not.toHaveBeenCalled();
	hidden.mockReturnValue(false);
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(50);
	expect(fill(label)).toBe('rgb(35, 38, 47)');
	expect(reads).not.toHaveBeenCalled();
	page.restore();
	scan.mockClear();
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(500);
	expect(scan).not.toHaveBeenCalled();
	expect(vi.getTimerCount()).toBe(0);
});

it('shares one form clock across corrected roots and drops removed roots', async () => {
	vi.useFakeTimers();
	const { row } = fixture('');
	const shadow = row.attachShadow({ mode: 'open' });
	const input = document.createElement('input');
	input.type = 'radio';
	const other = input.cloneNode();
	if (!(other instanceof HTMLInputElement)) throw new Error('Missing radio');
	input.checked = true;
	shadow.append(input, other);
	const timer = vi.spyOn(window, 'setInterval');
	page.apply({ ...fixed, additionalCorrections: true });
	expect(timer).toHaveBeenCalledOnce();
	const query = vi.spyOn(shadow, 'querySelectorAll');
	input.checked = false;
	other.checked = true;
	vi.advanceTimersByTime(500);
	expect(query).toHaveBeenCalledWith(':checked');
	expect(query).toHaveBeenCalledWith('*');
	row.remove();
	await Promise.resolve();
	query.mockClear();
	const remaining = vi.spyOn(document, 'querySelectorAll');
	vi.advanceTimersByTime(500);
	expect(query).not.toHaveBeenCalled();
	expect(remaining).toHaveBeenCalledWith(':checked');
});

it('does not reuse a marker after a sliced check loses an element', async () => {
	vi.useFakeTimers();
	const { row } = fixture('span{background:white}');
	const items = Array.from({ length: 150 }, () => document.createElement('span'));
	row.append(...items);
	page.apply({ ...fixed, additionalCorrections: true });
	let now = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => (now += 3));
	const reads = vi.spyOn(window, 'getComputedStyle');
	row.dispatchEvent(new Event('pointerover'));
	vi.advanceTimersToNextFrame();
	const candidates = [
		document.documentElement,
		document.body,
		...document.body.querySelectorAll('*'),
	];
	expect(reads.mock.calls.at(-1)?.[0]).toBe(candidates[127]);
	expect(reads.mock.calls.some(([node]) => node === candidates[128])).toBe(false);
	const last = items.at(-1);
	if (!last) throw new Error('Missing last item');
	last.remove();
	await Promise.resolve();
	vi.advanceTimersByTime(100);
	expect(reads.mock.calls.some(([node]) => node === last)).toBe(false);
	expect(last.getAttributeNames()).toEqual([]);
});

it('restores all roots if a silent state check fails after activation', () => {
	vi.useFakeTimers();
	const { row, badge } = fixture('');
	const root = row.attachShadow({ mode: 'open' });
	page.apply({ ...fixed, additionalCorrections: true });
	vi.spyOn(root, 'querySelectorAll').mockImplementationOnce(() => {
		throw new Error('state check failed');
	});
	expect(() => vi.advanceTimersByTime(500)).toThrow('state check failed');
	expect(root.adoptedStyleSheets).toHaveLength(0);
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(fill(badge)).toBe('rgb(255, 255, 255)');
	expect(vi.getTimerCount()).toBe(0);
});

it('applies fixed layout colors regardless of inline styles and restores author edits', () => {
	const { row } = fixture('.panel{background:white;color:black}');
	row.className = 'panel';
	row.style.height = '984px';
	page.apply(fixed);
	const style = getComputedStyle(row);
	const inherited = getComputedStyle(document.body).color;
	expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(style.color).toBe(inherited);
	row.style.background = 'white';
	row.style.color = 'black';
	expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(style.color).toBe(inherited);
	row.style.backgroundColor = 'red';
	expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(style.height).toBe('984px');
	page.restore();
	expect(style.backgroundColor).toBe('rgb(255, 0, 0)');
	expect(style.color).toBe('rgb(0, 0, 0)');
});

it('keeps nested layout containers transparent and readable in fixed mode', () => {
	const { row } = fixture('main,div{background:white;color:black} h2{color:navy}');
	const main = document.createElement('main');
	const label = document.createElement('h2');
	row.append(label);
	main.append(row);
	document.body.append(main);
	page.apply(fixed);
	expect(fill(main)).toBe('rgb(35, 38, 47)');
	expect(fill(row)).toBe('rgba(0, 0, 0, 0)');
	expect(getComputedStyle(label).color).toBe('rgb(232, 232, 232)');
	row.setAttribute('aria-selected', 'true');
	expect(fill(row)).not.toBe('rgba(0, 0, 0, 0)');
});

it('distinguishes relational feedback from an ordinary surface in palette mode', () => {
	const { row, badge } = fixture('div{background:white}div:has([open]){background:red}');
	row.append(badge);
	page.apply(palette);
	const before = fill(row);
	badge.toggleAttribute('open');
	expect(fill(row)).not.toBe(before);
	expect(fill(row)).not.toBe('rgb(255, 0, 0)');
	badge.toggleAttribute('open');
	expect(fill(row)).toBe(before);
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
	expect(style.backgroundColor).toBe('rgb(35, 38, 47)');
	expect(style.color).toBe('rgb(232, 232, 232)');
	expect(style.borderLeftColor).not.toBe('rgb(255, 0, 0)');
	row.className = 'alt';
	expect(fill(row)).toBe('rgb(35, 38, 47)');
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
		expect(fill(badge)).toBe('rgb(35, 38, 47)');
		row.dispatchEvent(new Event('pointerover'));
		page.apply(settings);
		await new Promise(requestAnimationFrame);
		expect(fill(badge)).toBe('rgb(255, 255, 255)');
		expect(document.adoptedStyleSheets).toHaveLength(1);
	}
);

it.each([fixed, palette])(
	'tunes shared colors and separates controls from surfaces: $colorStrategy',
	(settings) => {
		const { row } = fixture('button{background:white} a{color:blue}');
		const button = document.createElement('button');
		const article = document.createElement('article');
		const dialog = document.createElement('dialog');
		const link = document.createElement('a');
		link.href = '#';
		row.append(button, article, dialog, link);
		page.apply(settings);
		expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
		expect(fill(article)).toBe(settings === fixed ? 'rgb(41, 43, 52)' : 'rgba(0, 0, 0, 0)');
		expect(fill(button) === 'rgb(35, 38, 47)').toBe(settings === palette);
		expect(fill(dialog)).not.toBe(fill(button));
		const color = getComputedStyle(link).color;
		expect(color).not.toBe('rgb(0, 0, 255)');
		const border = getComputedStyle(button).borderTopColor;
		expect(border).not.toBe(getComputedStyle(button).color);
		page.apply({
			...settings,
			oled: true,
			contrast: 80,
			warmth: 100,
			saturation: 0,
			brightness: 90,
		});
		expect(fill(document.body)).toBe('rgb(0, 0, 0)');
		expect(getComputedStyle(link).color).not.toBe(color);
		expect(getComputedStyle(button).borderTopColor).not.toBe(border);
	}
);

it('keeps variable and literal alpha without emitting correction metadata in base-only mode', () => {
	const { row } = fixture(
		'div{color:rgb(10 20 30 / .5);background-color:var(--surface);--surface:white}div.clear{--surface:transparent}'
	);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(palette);
	const css = writes.mock.calls[0]?.[0];
	expect(css).not.toContain('@property');
	expect(css).not.toContain('data-ad-');
	const read = colorReader();
	expect(read(getComputedStyle(row).color)?.alpha).toBeCloseTo(0.5, 2);
	expect(read(fill(row))?.color).toEqual([35, 38, 47]);
	row.className = 'clear';
	expect(read(fill(row))).toBeUndefined();
});

it('keeps adaptive base CSS independent of correction properties and keyframe inspection', () => {
	const { row, style } = fixture(
		'@keyframes paint{to{color:red}} div{color:black;background:white} div.alt{color:var(--text);--text:red}'
	);
	const keyframes = style.sheet?.cssRules[0];
	if (!(keyframes instanceof CSSKeyframesRule)) throw new Error('Missing animation');
	const frames = vi.spyOn(keyframes, 'cssRules', 'get');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(base);
	expect(frames).not.toHaveBeenCalled();
	expect(writes.mock.calls[0]?.[0]).not.toContain('data-ad-');
	const text = getComputedStyle(row).color;
	expect(text).toBe('rgb(232, 232, 232)');
	row.className = 'alt';
	expect(getComputedStyle(row).color).not.toBe(text);
});

it('does not inspect keyframe definitions or infer accents with fixed corrections', () => {
	const { style, row } = fixture(
		'@keyframes pulse{from{background-color:white}to{background-color:red}} div{animation:pulse 1s infinite paused}'
	);
	const button = document.createElement('button');
	row.append(button);
	if (!style.sheet) throw new Error('Missing sheet');
	const source = vi.spyOn(style.sheet, 'cssRules', 'get');
	const queries = vi.spyOn(document, 'querySelectorAll');
	page.apply({ ...fixed, additionalCorrections: true });
	expect(source).not.toHaveBeenCalled();
	expect(queries.mock.calls.some(([selector]) => selector.includes('a[href]'))).toBe(false);
});

it('discovers existing shadow hosts without correction bindings', () => {
	const { row } = fixture('');
	const scope = row.attachShadow({ mode: 'open' });
	const style = document.createElement('style');
	style.textContent = 'span{background:white}';
	const span = document.createElement('span');
	scope.append(style, span);
	page.apply(palette);
	expect(fill(span)).toBe('rgb(35, 38, 47)');
	page.restore();
	expect(scope.adoptedStyleSheets).toHaveLength(0);
});

it('tracks stylesheet and open scope changes without starting correction checks', async () => {
	const { row } = fixture('div{background:white}');
	page.apply(base);
	const style = document.createElement('style');
	style.textContent = 'div{background:red}';
	document.body.append(style);
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(117, 0, 0)');
	const host = document.createElement('aside');
	const shadow = host.attachShadow({ mode: 'open' });
	const inner = document.createElement('div');
	shadow.append(style.cloneNode(true), inner);
	row.append(host, 'label');
	await Promise.resolve();
	expect(fill(inner)).toBe('rgb(117, 0, 0)');
	host.remove();
	await Promise.resolve();
	expect(shadow.adoptedStyleSheets).toHaveLength(0);
	style.remove();
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(35, 38, 47)');
});

it('leaves no correction work running after switching to base rules alone', async () => {
	vi.useFakeTimers();
	const { row, badge, style } = fixture('div{background:red}.unused{color:var(--ink)}');
	page.apply(defaults);
	expect(fill(badge)).toBe('rgb(35, 38, 47)');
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
	expect(fill(row)).toBe('rgb(117, 0, 0)');
	style.textContent = 'div{background:white}';
	await Promise.resolve();
	expect(fill(row)).toBe('rgb(35, 38, 47)');
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
});
