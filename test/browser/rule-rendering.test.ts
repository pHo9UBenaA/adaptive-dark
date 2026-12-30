import { afterEach, expect, it, vi } from 'vitest';

import { colorReader } from '../../src/adapters/dom/colors';
import { createPage } from '../../src/adapters/dom/page';
import { contrast, defaults, recolor } from '../../src/domain/palette';
import { blend } from '../../src/domain/theme';

const page = createPage(document);
const white = 'rgb(255, 255, 255)';
const dark = 'rgb(29, 29, 29)';
const red = 'rgb(106, 0, 0)';
const listRules = `
	article { background: white; color: black }
	main:has([aria-current]) article:nth-child(2) { background: red }
	main:has([aria-current]) article:nth-child(2) { color: navy }
`;

function list(css = listRules) {
	const style = document.createElement('style');
	style.textContent = css;
	const main = document.createElement('main');
	const first = document.createElement('article');
	const middle = document.createElement('article');
	main.append(first, middle, document.createElement('article'));
	document.body.append(style, main);
	page.apply(defaults);
	return { style, main, first, middle };
}

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	vi.useRealTimers();
});

it('lets Chrome restyle current and future matches without a conversion pass', async () => {
	vi.useFakeTimers();
	const { main, first, middle } = list();
	const read = window.getComputedStyle;
	const initial = read(middle).color;
	expect(read(document.documentElement).colorScheme).toBe('dark');
	expect(read(document.documentElement).backgroundColor).toBe('rgb(15, 15, 15)');
	expect(read(middle).backgroundColor).toBe(dark);
	expect(initial).toBe('rgb(232, 232, 232)');
	const reads = vi.spyOn(window, 'getComputedStyle');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	first.setAttribute('aria-current', 'true');
	expect(read(middle).backgroundColor).toBe(red);
	expect(read(middle).color).not.toBe(initial);
	const inserted = document.createElement('article');
	main.insertBefore(inserted, middle);
	expect(read(inserted).backgroundColor).toBe(red);
	expect(read(middle).backgroundColor).toBe(dark);
	first.removeAttribute('aria-current');
	expect(read(inserted).backgroundColor).toBe(dark);
	inserted.style.width = '50%';
	inserted.remove();
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(reads).not.toHaveBeenCalled();
	expect(writes).not.toHaveBeenCalled();
	page.restore();
	expect(read(middle).backgroundColor).toBe(white);
	middle.style.background = 'red';
	await Promise.resolve();
	expect(document.adoptedStyleSheets).toHaveLength(0);
});

it('keeps the active palette during title and script updates but rechecks the theme for CSS', async () => {
	vi.useFakeTimers();
	const { first } = list();
	const refresh = vi.fn();
	page.watchTheme(refresh);
	const script = document.createElement('script');
	script.type = 'application/json';
	const title = document.createElement('title');
	const theme = document.createElement('meta');
	theme.name = 'color-scheme';
	try {
		document.head.append(title, script);
		title.textContent = 'Inbox';
		script.remove();
		await Promise.resolve();
		if (title.firstChild) title.firstChild.textContent = 'Changed';
		await Promise.resolve();
		vi.advanceTimersByTime(40);
		expect(refresh).not.toHaveBeenCalled();
		expect(getComputedStyle(first).backgroundColor).toBe(dark);
		document.head.append(script, theme);
		if (title.firstChild) title.firstChild.textContent = 'Other';
		await Promise.resolve();
		vi.advanceTimersByTime(40);
		expect(refresh).toHaveBeenCalledOnce();
	} finally {
		title.remove();
		script.remove();
		theme.remove();
	}
});

it('does not leak print conditions or classify descendant selectors as the canvas', () => {
	const print = document.createElement('style');
	print.media = 'print';
	print.textContent = 'body main {background:red!important}';
	document.body.append(print);
	const { main, first } = list('body main {background:white} article.is-body {background:white}');
	first.className = 'is-body';
	expect(getComputedStyle(main).backgroundColor).toBe(dark);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
});

it('keeps priority, screen conditions and page colors through stylesheet edits', async () => {
	vi.useFakeTimers();
	const { first, middle, style, main } = list(`${listRules}
		body {background:white} @media screen {article {background:white!important}}
		@media print {article {background:blue!important}}
		@supports (display:grid) {main {background:red}}
		@supports (display:unsupported) {article {background:blue!important}}
		main {width:100%} article:first-child {background:red!important}`);
	first.setAttribute('aria-current', 'true');
	expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 15)');
	expect(getComputedStyle(middle).backgroundColor).toBe(dark);
	expect(middle.getAttributeNames()).toEqual([]);
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	expect(getComputedStyle(main).backgroundColor).toBe(red);
	style.textContent = listRules;
	await Promise.resolve();
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	const rule = style.sheet?.cssRules[1];
	if (!(rule instanceof CSSStyleRule)) throw new Error('Expected selection rule');
	rule.style.background = 'white';
	vi.advanceTimersByTime(500);
	expect(getComputedStyle(middle).backgroundColor).toBe(dark);
	expect(document.adoptedStyleSheets).toHaveLength(1);
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(getComputedStyle(middle).backgroundColor).toBe(white);
});

it('publishes inline corrections once without taking ownership of ordinary rows', async () => {
	vi.useFakeTimers();
	const panel = document.createElement('section');
	const badge = document.createElement('span');
	panel.style.cssText = 'background:white; color:black; border:1px solid black; opacity:1';
	badge.style.backgroundColor = 'blue';
	panel.append(badge);
	document.body.append(panel);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const { first, middle, main } = list(
		`${listRules}main {--ink:black} article {color:var(--ink)}`
	);
	expect(writes).toHaveBeenCalledTimes(2);
	expect(getComputedStyle(panel).backgroundColor).toBe(dark);
	expect(getComputedStyle(panel).color).toBe('rgb(232, 232, 232)');
	for (const side of ['top', 'right', 'bottom', 'left']) {
		expect(getComputedStyle(panel).getPropertyValue(`border-${side}-color`)).not.toBe(
			'rgb(0, 0, 0)'
		);
	}
	const blue = recolor([0, 0, 255], 'surface', [0, 0, 0], defaults);
	expect(colorReader()(getComputedStyle(badge).backgroundColor)?.color).toEqual(blue);
	writes.mockClear();
	const attributes = vi.spyOn(panel, 'setAttribute');
	panel.style.width = '50px';
	main.append(panel);
	main.append(document.createElement('div'));
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	expect(middle.getAttributeNames()).toEqual([]);
	await Promise.resolve();
	vi.advanceTimersByTime(500);
	expect(writes).not.toHaveBeenCalled();
	panel.style.backgroundColor = 'red';
	badge.style.backgroundColor = 'white';
	main.append(panel);
	await Promise.resolve();
	vi.advanceTimersToNextFrame();
	expect(writes).toHaveBeenCalledOnce();
	expect(attributes).not.toHaveBeenCalled();
	expect(document.adoptedStyleSheets).toHaveLength(2);
	expect(getComputedStyle(panel).backgroundColor).toBe(red);
	expect(getComputedStyle(badge).backgroundColor).toBe(dark);
	panel.removeAttribute('style');
	badge.remove();
	await Promise.resolve();
	vi.advanceTimersToNextFrame();
	expect(panel.getAttributeNames()).toEqual([]);
	expect(badge.getAttributeNames()).toEqual(['style']);
	expect(document.adoptedStyleSheets).toHaveLength(1);
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
});

it('distinguishes the inline canvas from surfaces and prunes only detached bindings', async () => {
	document.body.style.background = 'white';
	try {
		const { first, main } = list();
		const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		first.style.backgroundColor = 'red';
		main.append(icon);
		await Promise.resolve();
		expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 15)');
		expect(getComputedStyle(first).backgroundColor).toBe(red);
		expect(icon.getAttributeNames()).toEqual([]);
		first.remove();
		await Promise.resolve();
		expect(first.getAttributeNames()).toEqual(['style']);
		expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 15)');
		page.restore();
		expect(
			document.body.getAttributeNames().filter((name) => name.startsWith('data-ad-'))
		).toEqual([]);
		expect(getComputedStyle(document.body).backgroundColor).toBe(white);
	} finally {
		document.body.removeAttribute('style');
	}
});

it('does not bind transparent, current-color or layout-only declarations', () => {
	const gap = document.createElement('div');
	gap.style.cssText =
		'background:transparent;color:transparent;border:1px solid currentcolor;border-left-color:transparent';
	document.body.append(gap);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const { first, middle } = list();
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	expect(getComputedStyle(gap).color).toBe('rgba(0, 0, 0, 0)');
	expect(gap.getAttributeNames()).toEqual(['style']);
	expect(writes).toHaveBeenCalledOnce();
});

it.each([
	'opacity:.5',
	'mask-image:linear-gradient(white,black)',
	'mix-blend-mode:multiply',
	'background-image:linear-gradient(white,red)',
	'color:black!important',
	'background-color:white!important',
])('preserves both sides of an inline pair under %s', (effect) => {
	const panel = document.createElement('section');
	panel.style.cssText = `background:white;color:black;${effect}`;
	document.body.append(panel);
	const { first, middle } = list();
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	expect(getComputedStyle(panel).backgroundColor).toBe(white);
	expect(getComputedStyle(panel).color).toBe('rgb(0, 0, 0)');
});

it('preserves inherited author ink for an inline image and restores selector colors on removal', async () => {
	const { first, middle } = list(
		'main {color:navy} article{background:white} article.active{background:red}'
	);
	first.style.backgroundImage = 'url("data:,")';
	await Promise.resolve();
	expect(getComputedStyle(first).backgroundColor).toBe(white);
	expect(getComputedStyle(first).color).toBe('rgb(0, 0, 128)');
	middle.className = 'active';
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	first.removeAttribute('style');
	await Promise.resolve();
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	expect(getComputedStyle(first).color).not.toBe('rgb(0, 0, 128)');
});

it('keeps a locked inline ink and does not inherit a parent surface through an image', () => {
	const badge = document.createElement('span');
	badge.style.cssText = 'background-image:url("data:,");color:navy';
	const panel = document.createElement('section');
	panel.append(badge);
	document.body.append(panel);
	list(`${listRules}section{background:white;color:black}`);
	expect(getComputedStyle(panel).backgroundColor).toBe(dark);
	expect(getComputedStyle(badge).backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(getComputedStyle(badge).color).toBe('rgb(0, 0, 128)');
});

it('does not treat a compositing group as a single image label', () => {
	const panel = document.createElement('section');
	const label = document.createElement('span');
	panel.append(label);
	document.body.append(panel);
	list(`${listRules}section{opacity:.5} span{background:white;color:navy}`);
	expect(getComputedStyle(label).backgroundColor).toBe(white);
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 128)');
});

it('resolves inline references in their own environment', () => {
	const panel = document.createElement('section');
	panel.style.cssText = 'color:red;background:currentcolor';
	document.body.append(panel);
	list();
	expect(getComputedStyle(panel).backgroundColor).toBe(red);
});

it('publishes one correction for inline paint and image-backed labels while keeping other rows live', async () => {
	vi.useFakeTimers();
	const panel = document.createElement('section');
	panel.style.background = 'blue';
	document.body.append(panel);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const { first, middle } = list(`${listRules}
		article:first-child {background-image:linear-gradient(white,red)}
		article:first-child.hot {color:navy;background-color:ivory}
		article:first-child.plain {background-image:none}`);
	expect(writes).toHaveBeenCalledTimes(2);
	expect(getComputedStyle(first).backgroundColor).toBe(white);
	expect(getComputedStyle(first).color).toBe('rgb(0, 0, 0)');
	writes.mockClear();
	first.toggleAttribute('aria-current');
	first.className = 'hot';
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(255, 255, 240)');
	expect(getComputedStyle(first).color).toBe('rgb(0, 0, 128)');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(writes).not.toHaveBeenCalled();
	first.className = 'plain';
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	expect(writes).toHaveBeenCalledOnce();
	page.restore();
	expect(first.getAttributeNames().sort()).toEqual(['aria-current', 'class']);
});

it('retires provisional bindings when an unrelated image needs author colors', () => {
	const panel = document.createElement('section');
	panel.style.background = 'red';
	document.body.append(panel);
	list(`${listRules} article{background-image:linear-gradient(white,red)}`);
	expect(getComputedStyle(panel).backgroundColor).toBe(red);
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(panel.getAttributeNames()).toEqual(['style']);
});

it('keeps the base and one correction sheet beside foreign sheets for an image group', () => {
	const other = new CSSStyleSheet();
	document.adoptedStyleSheets.push(other);
	try {
		const { main, first } = list(
			`${listRules} main {background-image:linear-gradient(white,red);color:navy}`
		);
		expect(getComputedStyle(main).color).toBe('rgb(0, 0, 128)');
		expect(getComputedStyle(first).backgroundColor).toBe(dark);
		expect(document.adoptedStyleSheets).toHaveLength(3);
		page.restore();
		expect(document.adoptedStyleSheets).toEqual([other]);
	} finally {
		document.adoptedStyleSheets = [];
	}
});

it('rolls back both publications if the correction sheet fails', () => {
	const badge = document.createElement('span');
	badge.style.color = 'black';
	document.body.append(badge);
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync')
		.mockReturnValueOnce(undefined)
		.mockImplementationOnce(() => {
			throw new Error('correction failed');
		});
	expect(() => list(`${listRules}.unused{opacity:.5}`)).toThrow('correction failed');
	const requests = vi.spyOn(window, 'requestAnimationFrame');
	badge.dispatchEvent(new Event('change'));
	expect(requests).not.toHaveBeenCalled();
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(badge.getAttributeNames()).toEqual(['style']);
});

it('rechecks new subtrees and returns inline colors to their author on teardown', async () => {
	const { main } = list();
	const block = document.createElement('section');
	const box = document.createElement('span');
	block.append(box);
	box.style.backgroundColor = 'red';
	main.append(block);
	await Promise.resolve();
	expect(getComputedStyle(box).backgroundColor).toBe(red);
	page.restore();
	expect(getComputedStyle(box).backgroundColor).toBe('rgb(255, 0, 0)');
});

it('does not leave selector output behind when an element needs resolved values', async () => {
	const { middle } = list();
	middle.style.background = 'var(--fill)';
	middle.style.setProperty('--fill', 'red');
	await Promise.resolve();
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	page.restore();
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(getComputedStyle(middle).backgroundColor).toBe('rgb(255, 0, 0)');
});

it('releases only the removed stylesheet and notices a disabled sheet becoming active', async () => {
	vi.useFakeTimers();
	const extra = document.createElement('style');
	extra.textContent = 'article:first-child{background:red}';
	document.body.append(extra);
	extra.disabled = true;
	const { first } = list();
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	extra.disabled = false;
	vi.advanceTimersByTime(500);
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	extra.remove();
	await Promise.resolve();
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
});

it.each([
	['role', 'dialog'],
	['popover', 'auto'],
])('handles a newly elevated %s surface', async (attribute, value) => {
	const { first } = list();
	first.setAttribute(attribute, value);
	await Promise.resolve();
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(43, 43, 43)');
});

function withOpaque(css: string) {
	vi.useFakeTimers();
	const external = document.createElement('style');
	external.textContent = css;
	document.body.append(external);
	if (!external.sheet) throw new Error('Missing fixture sheet');
	vi.spyOn(external.sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('Opaque', 'SecurityError');
	});
	return list();
}

it('does not schedule a second audit for the correction markers it just published', async () => {
	const { first, middle } = withOpaque('main article.active{background:red}');
	const requests = vi.spyOn(window, 'requestAnimationFrame');
	first.className = 'active';
	await Promise.resolve();
	vi.advanceTimersByTime(20);
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	requests.mockClear();
	await Promise.resolve();
	expect(requests).not.toHaveBeenCalled();
	middle.style.backgroundColor = 'blue';
	await Promise.resolve();
	const release = vi.spyOn(middle, 'removeAttribute');
	vi.advanceTimersByTime(20);
	expect(release).not.toHaveBeenCalled();
});

it('checks mixed sheets once per frame and cancels pending checks on restore', () => {
	const { first } = withOpaque('.unused {background:red}');
	const reads = vi.spyOn(window, 'getComputedStyle');
	const request = vi.spyOn(window, 'requestAnimationFrame');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	for (const type of [
		'pointerover',
		'pointerout',
		'pointerdown',
		'pointerup',
		'focusin',
		'focusout',
		'change',
	]) {
		request.mockClear();
		reads.mockClear();
		first.dispatchEvent(new Event(type));
		first.dispatchEvent(new Event(type));
		expect(request).toHaveBeenCalledOnce();
		vi.advanceTimersByTime(20);
		expect(reads).toHaveBeenCalledWith(first);
		expect(writes).not.toHaveBeenCalled();
	}
	first.dispatchEvent(new Event('pointerover'));
	page.restore();
	reads.mockClear();
	request.mockClear();
	first.dispatchEvent(new Event('pointerover'));
	vi.advanceTimersByTime(40);
	expect(request).not.toHaveBeenCalled();
	expect(reads).not.toHaveBeenCalled();
});

it('finishes a cheap check in one frame without scheduling a second pass', async () => {
	const { main } = withOpaque('.unused {color:blue}');
	const last = document.createElement('article');
	main.append(...Array.from({ length: 150 }, () => document.createElement('article')), last);
	await Promise.resolve();
	vi.spyOn(performance, 'now').mockReturnValue(1);
	const reads = vi.spyOn(window, 'getComputedStyle');
	vi.advanceTimersByTime(16);
	expect(reads.mock.calls.at(-1)?.[0]).toBe(last);
	reads.mockClear();
	vi.advanceTimersByTime(40);
	expect(reads).not.toHaveBeenCalled();
	page.restore();
	last.dispatchEvent(new Event('pointerup'));
	vi.advanceTimersByTime(40);
	expect(reads).not.toHaveBeenCalled();
});

it('resumes expensive checks and revisits earlier rows changed during the scan', async () => {
	const { main, first } = withOpaque('article[open]{background:red}');
	const last = document.createElement('article');
	main.append(...Array.from({ length: 180 }, () => document.createElement('article')), last);
	await Promise.resolve();
	let clock = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => (clock += 2));
	const reads = vi.spyOn(window, 'getComputedStyle');
	const visited = (row: Element) => reads.mock.calls.some(([node]) => node === row);
	vi.advanceTimersByTime(16);
	expect(visited(first)).toBe(true);
	expect(visited(last)).toBe(false);
	reads.mockClear();
	first.toggleAttribute('open', true);
	await Promise.resolve();
	vi.advanceTimersByTime(16);
	expect(visited(last)).toBe(true);
	expect(visited(first)).toBe(false);
	// The second scan also spans two frames. Commit its changes together.
	vi.advanceTimersByTime(32);
	expect(getComputedStyle(first).backgroundColor).toBe(red);
});

it('limits opaque readback to one slice and restores markers before yielding', async () => {
	const rows = Array.from({ length: 160 }, () => document.createElement('aside'));
	document.body.append(...rows);
	const { first } = withOpaque('aside {background:white;color:black}');
	const last = rows.at(-1);
	if (!last) throw new Error('Missing row');
	const check = (row: Element) => {
		expect(getComputedStyle(row).backgroundColor).toBe(dark);
		expect(getComputedStyle(row).color).toBe('rgb(232, 232, 232)');
	};
	check(last);
	const reads = vi.spyOn(window, 'getComputedStyle');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	let clock = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => (clock += 2));
	first.dispatchEvent(new Event('change'));
	vi.advanceTimersByTime(16);
	expect(reads.mock.calls.some(([node]) => node === last)).toBe(false);
	for (const row of rows) check(row);
	reads.mockClear();
	await Promise.resolve();
	vi.advanceTimersByTime(16);
	expect(reads.mock.calls.some(([node]) => node === last)).toBe(true);
	check(last);
	expect(writes).not.toHaveBeenCalled();
});

it('publishes mixed inline and distant residual colors once across slices', async () => {
	const { main, first } = withOpaque(
		'main.hot aside{background:white}main.hot aside:last-child{background:red}'
	);
	const rows = Array.from({ length: 160 }, () => document.createElement('aside'));
	main.append(...rows);
	first.style.backgroundColor = 'blue';
	main.className = 'hot';
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	let clock = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => (clock += 2));
	await Promise.resolve();
	vi.advanceTimersByTime(48);
	expect(writes).toHaveBeenCalledOnce();
	expect(getComputedStyle(first).backgroundColor).not.toBe('rgb(0, 0, 255)');
	const start = rows[0],
		end = rows.at(-1);
	if (!start || !end) throw new Error('Missing rows');
	expect(getComputedStyle(start).backgroundColor).toBe(dark);
	expect(getComputedStyle(end).backgroundColor).toBe(red);
});

it('removes both sheets and markers after a deferred publication failure', async () => {
	const { first } = withOpaque('main article.hot{background:white}');
	first.className = 'hot';
	await Promise.resolve();
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementationOnce(() => {
		throw new Error('deferred failure');
	});
	expect(() => vi.advanceTimersByTime(20)).toThrow('deferred failure');
	expect(document.adoptedStyleSheets).toHaveLength(0);
	expect(first.getAttributeNames()).toEqual(['class']);
});

it('does not check mixed sheets while hidden', () => {
	const { first } = withOpaque('.unused {color:blue}');
	const reads = vi.spyOn(window, 'getComputedStyle');
	first.dispatchEvent(new Event('pointerdown'));
	vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
	vi.advanceTimersByTime(20);
	const request = vi.spyOn(window, 'requestAnimationFrame');
	first.dispatchEvent(new Event('pointerup'));
	expect(request).not.toHaveBeenCalled();
	expect(reads).not.toHaveBeenCalled();
});

it('checks silent form changes even when the readable rules stay the same', () => {
	const { first, middle, style } = withOpaque(
		'main:has(:checked) article:nth-child(2){background:red}'
	);
	style.textContent += 'input{color:black;background:white}';
	const checkbox = document.createElement('input');
	checkbox.type = 'checkbox';
	const other = document.createElement('input');
	other.type = 'checkbox';
	other.checked = true;
	const steady = document.createElement('input');
	steady.type = 'checkbox';
	steady.checked = true;
	first.append(checkbox);
	document.body.append(other, steady);
	page.apply(defaults);
	expect(middle.getAttributeNames()).toEqual([]);
	const reads = vi.spyOn(window, 'getComputedStyle');
	vi.advanceTimersByTime(500);
	expect(reads).not.toHaveBeenCalled();
	steady.checked = false;
	vi.advanceTimersByTime(500);
	expect(reads).toHaveBeenCalledWith(first);
	steady.checked = true;
	vi.advanceTimersByTime(500);
	other.checked = false;
	checkbox.checked = true;
	vi.advanceTimersByTime(900);
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
});

it.each([
	['black', 'white'],
	['oklab(95% 0 0)', 'black'],
	['oklab(15% 0 0 / 0.5)', 'white'],
])('remaps an uncovered %s surface even if the existing text is legible', (fill, ink) => {
	const { first } = withOpaque(`main article {background:${fill};color:${ink}}`);
	expect(first.getAttributeNames().some((name) => name.startsWith('data-ad-'))).toBe(true);
	expect(document.adoptedStyleSheets).toHaveLength(2);
	expect(
		Array.from(document.adoptedStyleSheets[0]?.cssRules ?? []).some((rule) =>
			rule.cssText.includes(':has(')
		)
	).toBe(true);
	const read = colorReader();
	const original = read(fill);
	if (!original) throw new Error('Expected a surface');
	const actual = read(getComputedStyle(first).backgroundColor);
	expect(actual?.color).toEqual(recolor(original.color, 'surface', [0, 0, 0], defaults));
	expect(actual?.alpha).toBeCloseTo(original.alpha, 2);
});

it('reads known mixed-sheet colors without walking their ancestors for every row', () => {
	const { main } = withOpaque('.unused {color:navy}');
	const reads = vi.spyOn(window, 'getComputedStyle');
	main.dispatchEvent(new Event('change'));
	vi.advanceTimersByTime(20);
	expect(reads.mock.calls.filter(([element]) => element === main)).toHaveLength(1);
});

it('uses the planned parent surface for a child with independent foreign ink', () => {
	const { first, middle } = withOpaque(
		'main{background:white} main article:first-child{background:transparent;color:black}'
	);
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	expect(getComputedStyle(first).backgroundColor).toBe('rgba(0, 0, 0, 0)');
	expect(getComputedStyle(first).color).toBe('rgb(232, 232, 232)');
});

it('localizes an unmatched translucent surface on a fully readable page', async () => {
	vi.useFakeTimers();
	const { first, middle } = list(`${listRules}
		article:first-child {background-color:rgba(255,0,0,.5)}
		article:first-child.flat {background:white}`);
	expect(getComputedStyle(first).backgroundColor).toBe('rgba(106, 0, 0, 0.5)');
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	first.className = 'flat';
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	expect(first.getAttributeNames().sort()).toEqual(['aria-current', 'class']);
});

it('remaps low-alpha literal ink only where the displayed pair needs correction', () => {
	const { first, middle } = list(`${listRules} article:first-child {color:rgba(0,0,0,.1)}`);
	const text = colorReader()(getComputedStyle(first).color);
	if (!text) throw new Error('Expected visible text');
	expect(text.alpha).toBeGreaterThan(0.5);
	expect(text.alpha).toBeLessThan(1);
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
});

it('does not retain an opacity correction when a selector becomes transparent', async () => {
	vi.useFakeTimers();
	const { first } = list(
		`article:first-child{color:var(--ink);background:white;--ink:rgb(0 0 0 / .1)} article.hidden{--ink:transparent}`
	);
	expect(first.getAttributeNames().some((name) => name.startsWith('data-ad-'))).toBe(true);
	first.className = 'hidden';
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(first.getAttributeNames()).toEqual(['class']);
	expect(document.adoptedStyleSheets).toHaveLength(1);
});

it('keeps the canvas and corrections separate with only unreadable definitions', () => {
	const sheet = document.createElement('style');
	sheet.textContent = 'html{background:white} section{background:white;color:black}';
	const panel = document.createElement('section');
	document.body.append(sheet, panel);
	if (!sheet.sheet) throw new Error('Missing stylesheet');
	vi.spyOn(sheet.sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('opaque', 'SecurityError');
	});
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	page.apply(defaults);
	expect(writes).toHaveBeenCalledTimes(2);
	expect(getComputedStyle(document.documentElement).backgroundColor).toBe('rgb(15, 15, 15)');
	expect(getComputedStyle(panel).backgroundColor).toBe(dark);
	expect(getComputedStyle(panel).color).toBe('rgb(232, 232, 232)');
	page.restore();
	expect(getComputedStyle(panel).backgroundColor).toBe(white);
});

it('corrects an opaque body color, preserving other adopted sheets', () => {
	const other = new CSSStyleSheet();
	document.adoptedStyleSheets.push(other);
	try {
		withOpaque('body {background:white}');
		expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(15, 15, 15)');
		page.restore();
		expect(document.adoptedStyleSheets).toEqual([other]);
	} finally {
		document.adoptedStyleSheets = [];
	}
});

it('rolls back a failed mixed-sheet read and leaves the next activation usable', () => {
	vi.spyOn(window, 'getComputedStyle').mockImplementationOnce(() => {
		throw new Error('style read failed');
	});
	expect(() => withOpaque('.unused{color:red}')).toThrow('style read failed');
	expect(document.adoptedStyleSheets).toHaveLength(0);
	page.apply(defaults);
	expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
});

it('keeps readable foreign ink but corrects an unreadable foreground when it appears', async () => {
	const { first } = withOpaque('main article{color:white} article.unreadable{color:black}');
	expect(first.getAttributeNames()).toEqual([]);
	expect(getComputedStyle(first).color).toBe(white);
	first.className = 'unreadable';
	await Promise.resolve();
	vi.advanceTimersByTime(20);
	expect(getComputedStyle(first).color).toBe('rgb(232, 232, 232)');
});

it('withdraws a contrast correction when foreign ink becomes readable again', async () => {
	const { first, middle } = withOpaque(
		'main article:first-child{color:black} main article:first-child.ok{color:white}'
	);
	expect(getComputedStyle(first).color).toBe('rgb(232, 232, 232)');
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	first.className = 'ok';
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(getComputedStyle(first).color).toBe(white);
	expect(first.getAttributeNames().sort()).toEqual(['aria-current', 'class']);
});

it('leaves opaque images under author control', () => {
	const { first } = withOpaque('main article {background-image:linear-gradient(white,red)}');
	expect(getComputedStyle(first).backgroundColor).toBe(white);
});

it('keeps CSS rendering until an opaque rule actually changes a distant surface', async () => {
	const { main, first, middle } = withOpaque(
		'main:has([open]) article:last-child {background:red}'
	);
	const last = main.lastElementChild;
	if (!last) throw new Error('Missing last row');
	last.textContent = 'Last row';
	first.setAttribute('aria-current', 'true');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	expect(middle.getAttributeNames()).toEqual([]);
	first.toggleAttribute('open', true);
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(getComputedStyle(last).backgroundColor).toBe(red);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	first.removeAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(dark);
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(writes).not.toHaveBeenCalled();
	first.removeAttribute('open');
	await Promise.resolve();
	vi.advanceTimersByTime(900);
	expect(getComputedStyle(last).backgroundColor).toBe(dark);
	expect(last.getAttributeNames()).toEqual([]);
	expect(document.adoptedStyleSheets).toHaveLength(1);
	page.restore();
	expect(getComputedStyle(last).backgroundColor).toBe(white);
});

it('discovers a new shadow host and removes its local sheet on restore', async () => {
	const { main } = list();
	const host = document.createElement('section');
	const shadow = host.attachShadow({ mode: 'open' });
	const box = document.createElement('span');
	box.style.backgroundColor = 'red';
	shadow.append(box);
	main.append(host);
	await Promise.resolve();
	expect(getComputedStyle(box).backgroundColor).toBe(red);
	page.restore();
	expect(shadow.adoptedStyleSheets).toHaveLength(0);
});

it.each(['background', 'background-color'])(
	'lets Chrome resolve %s variables per consumer as they change',
	(property) => {
		const { first, middle } = list(`main:focus-within{padding:0}
		@font-face{font-family:test;src:local(test)}
		@keyframes move { from {transform:none;opacity:0} to {transform:translateX(10px);opacity:1} }
		.icon {background-color:currentColor}
		main {--fill:white;--ink:black}
		article {${property}:var(--fill);color:var(--ink)}
		article.hot {--fill:red}
		.unused {background-image:linear-gradient(white,red);opacity:.5;border:1px solid white}`);
		const read = colorReader();
		const colors = () => read(getComputedStyle(first).backgroundColor)?.color;
		expect(colors()).toEqual([29, 29, 29]);
		first.className = 'hot';
		expect(colors()).toEqual([106, 0, 0]);
		expect(read(getComputedStyle(middle).backgroundColor)?.color).toEqual([29, 29, 29]);
		const tuning = { ...defaults, brightness: 110, warmth: 15, saturation: 80, contrast: 105 };
		page.apply(tuning);
		expect(colors()).toEqual(recolor([255, 0, 0], 'surface', [0, 0, 0], tuning));
		expect(read(getComputedStyle(first).color)?.color).toEqual(
			recolor([0, 0, 0], 'text', [0, 0, 0], tuning)
		);
		first.className = '';
		expect(colors()).toEqual(recolor([255, 255, 255], 'surface', [0, 0, 0], tuning));
		page.restore();
		expect(getComputedStyle(first).backgroundColor).toBe(white);
	}
);

it.each([
	'background:currentcolor;color:red',
	'all:initial;background:red',
	'background:rgb(255 0 0 / .5)',
])('uses the resolved input for %s', (declarations) => {
	const { first } = list(`${listRules}@media screen {article {${declarations}}}`);
	const expected = declarations.includes('.5') ? 'rgba(106, 0, 0, 0.5)' : red;
	expect(getComputedStyle(first).backgroundColor).toBe(expected);
});

it('tints neutral surfaces but preserves OLED black and colors at the chroma boundary', () => {
	const button = document.createElement('button');
	document.body.append(button, button.cloneNode());
	const { first, middle } = list(
		`button{background:red}article{background:white} article:nth-child(2){background:rgb(255,243,255)}`
	);
	const root = document.documentElement;
	expect(getComputedStyle(root).backgroundColor).toBe('rgb(22, 15, 15)');
	page.apply({ ...defaults, oled: true });
	expect(getComputedStyle(root).backgroundColor).toBe('rgb(0, 0, 0)');
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(36, 28, 28)');
	expect(colorReader()(getComputedStyle(middle).backgroundColor)?.color).toEqual(
		recolor([255, 243, 255], 'surface', [0, 0, 0], defaults)
	);
	expect(getComputedStyle(button).backgroundColor).toBe(red);
});

it('keeps currentColor live and respects each border side and priority', () => {
	const { first, middle } =
		list(`article{background:white;color:black;border:1px solid black!important}
	article:first-child{border-color:currentColor!important}
	main{border:1px solid red}`);
	const style = getComputedStyle(middle);
	const border = recolor([0, 0, 0], 'border', [29, 29, 29], defaults);
	for (const side of ['top', 'right', 'bottom', 'left']) {
		const property = `border-${side}-color`;
		expect(colorReader()(style.getPropertyValue(property))?.color).toEqual(border);
		expect(getComputedStyle(first).getPropertyValue(property)).toBe(
			getComputedStyle(first).color
		);
	}
	const normal = document.adoptedStyleSheets[0]?.cssRules[3];
	if (!(normal instanceof CSSStyleRule)) throw new Error('Expected main rule');
	expect(normal.style.getPropertyPriority('border-top-color')).toBe('');
});

it('does not resample existing controls on unrelated insertions or republish a stable accent', async () => {
	const button = document.createElement('button');
	document.body.append(button);
	const { main, first } = list('button{background:red}article{background:white}');
	const reads = vi.spyOn(window, 'getComputedStyle');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	main.append(document.createElement('span'));
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalledWith(button);
	main.append(document.createElement('a'));
	main.append(button.cloneNode());
	await Promise.resolve();
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(36, 28, 28)');
	writes.mockClear();
	main.append(button.cloneNode());
	await Promise.resolve();
	expect(writes).not.toHaveBeenCalled();
});

it('limits OLED black to the page and honors both levels of media conditions', () => {
	const { first, style } = list(`:root {--fill:white} body {background-color:var(--fill)}
		main:has(article) article{background:var(--fill)!important;color:black!important}
		@media print {article{background:red!important}}`);
	style.media = 'screen';
	page.apply({ ...defaults, oled: true });
	expect(first.getAttributeNames()).toEqual([]);
	expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(0, 0, 0)');
	expect(colorReader()(getComputedStyle(first).backgroundColor)?.color).toEqual([29, 29, 29]);
	const output = document.adoptedStyleSheets.at(-1);
	const group = output?.cssRules[1];
	if (!(group instanceof CSSMediaRule)) throw new Error('Expected stylesheet media condition');
	expect(group.conditionText).toBe('screen');
	const row = group.cssRules[1];
	if (!(row instanceof CSSStyleRule)) throw new Error('Expected row rule');
	expect(row.style.getPropertyPriority('background-color')).toBe('important');
	expect(row.style.getPropertyPriority('color')).toBe('important');
});

it('combines variable contrast and image corrections without pinning later text colors', async () => {
	vi.useFakeTimers();
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const { first, middle } = list(`${listRules}
		main {--ink:rgb(0 0 0 / .1)}
		article:first-child {color:var(--ink)}
		article:first-child.hidden {--ink:transparent}
		article:first-child.ready {--ink:navy}
		article:last-child {background-image:linear-gradient(white,red)}`);
	expect(writes).toHaveBeenCalledTimes(2);
	const read = colorReader();
	const text = read(getComputedStyle(first).color);
	if (!text) throw new Error('Missing dim text');
	const background = [29, 29, 29] as const;
	expect(contrast(blend(text.color, background, text.alpha), background)).toBeGreaterThanOrEqual(
		4.5
	);
	expect(text.alpha).toBeLessThan(1);
	writes.mockClear();
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(writes).not.toHaveBeenCalled();
	first.className = 'hidden';
	expect(read(getComputedStyle(first).color)).toBeUndefined();
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(read(getComputedStyle(first).color)).toBeUndefined();
	first.className = 'ready';
	expect(read(getComputedStyle(first).color)?.color).toEqual(
		recolor([0, 0, 128], 'text', background, defaults)
	);
	await Promise.resolve();
	vi.advanceTimersByTime(40);
	expect(first.getAttributeNames().sort()).toEqual(['aria-current', 'class']);
});

it('detects insufficient contrast when a variable changes without a second color declaration', async () => {
	vi.useFakeTimers();
	const { first } =
		list(`main:has(article) {--ink:black} article {color:var(--ink);background:white}
		article.dim {--ink:rgb(0 0 0 / .1)}`);
	expect(first.getAttributeNames()).toEqual([]);
	first.className = 'dim';
	await Promise.resolve();
	vi.advanceTimersByTime(20);
	expect(getComputedStyle(first).color).not.toContain('0.1)');
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
});

it('keeps named and anonymous container conditions live without copying property registrations', () => {
	const { first, main } = list(`${listRules}
		@property --ratio {syntax:'<number>';inherits:true;initial-value:0}
		main {container:inbox / inline-size;width:100px}
		@container inbox (width > 150px) {article {background:red}}
		@container other (width > 150px) {article {background:blue}}
		@container (width > 250px) {article {background:white}}`);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	main.style.width = '200px';
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	main.style.width = '300px';
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	expect(writes).not.toHaveBeenCalled();
});

it.each(['color:black', 'background:white', 'background-color:red'])(
	'leaves dormant %s keyframes to the author without binding ordinary rows',
	(declaration) => {
		const { first, middle } = list(`${listRules}@keyframes pulse {to{${declaration}}}`);
		first.setAttribute('aria-current', 'true');
		expect(getComputedStyle(middle).backgroundColor).toBe(red);
		expect(first.getAttributeNames()).toEqual(['aria-current']);
	}
);

it('keeps transform-only consumers on selectors while an ink animation is dormant', () => {
	const { first, middle } = list(`${listRules}
		@keyframes shift { to {transform:translateX(10px)} }
		@keyframes ink { to {color:red} }
		article {animation:shift 1s paused}`);
	first.toggleAttribute('aria-current');
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	first.dispatchEvent(new AnimationEvent('animationstart', { animationName: 'ink' }));
	expect(writes).not.toHaveBeenCalled();
	expect(getComputedStyle(middle).backgroundColor).toBe(red);
});

it('reconsiders a dormant surface animation when it starts', async () => {
	const { first } = list(`${listRules}
		@keyframes pulse {from{background-color:red}to{background-color:white}}
		article.active{animation:pulse 1s linear infinite paused}`);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	first.dispatchEvent(new AnimationEvent('animationstart', { animationName: 'slide' }));
	expect(writes).not.toHaveBeenCalled();
	first.className = 'active';
	first.dispatchEvent(new AnimationEvent('animationstart', { animationName: 'pulse' }));
	await vi.waitFor(() => expect(getComputedStyle(first).backgroundColor).toBe(red));
	page.restore();
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(255, 0, 0)');
});

it('honors a late author reset without reintroducing a losing rule', () => {
	const { middle } = list(`${listRules} article {all:initial}`);
	expect(getComputedStyle(middle).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

it('keeps a dormant image rule cheap until the affected row is revealed', async () => {
	vi.useFakeTimers();
	const { first } =
		list(`${listRules} article:first-child {display:none;background-image:linear-gradient(white,red)}
	article:first-child.open{display:block}`);
	expect(first.getAttributeNames()).toEqual([]);
	first.className = 'open';
	await Promise.resolve();
	vi.advanceTimersByTime(20);
	expect(getComputedStyle(first).backgroundColor).toBe(white);
});

it('reopens named layers in the author order without duplicating unrelated at-rules', () => {
	const { first, middle } = list(`
		@font-feature-values Example { @styleset { fancy:1 } }
		@counter-style stars {system:cyclic;symbols:'*';suffix:' '}
		@layer reset, theme;
		@layer theme { @layer base { article {background:white;color:black} } }
		@layer reset { article {background:red} }
		@media screen { @layer theme.base {article.hot {background:red}} }
		@media print { @layer theme.base {article.hot {background:white}} }
		article:nth-child(2){background:white}`);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
	first.className = 'hot';
	middle.className = 'hot';
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	expect(getComputedStyle(middle).backgroundColor).toBe(dark);
	const output = document.adoptedStyleSheets.at(-1);
	expect(
		Array.from(output?.cssRules ?? []).some(
			(rule) =>
				rule instanceof CSSCounterStyleRule || rule instanceof CSSFontFeatureValuesRule
		)
	).toBe(false);
	page.restore();
	expect(getComputedStyle(first).backgroundColor).toBe('rgb(255, 0, 0)');
});

it('does not assign an anonymous layer a new position relative to named layers', () => {
	const { first } = list(
		'@layer {article{background:red}} @layer brand{article{background:white}}'
	);
	expect(getComputedStyle(first).backgroundColor).toBe(dark);
});

it('keeps important surfaces protected inside a named layer and media rule', () => {
	const { first } = list(
		`${listRules}@layer brand{@media screen {article{background:white!important}}}`
	);
	expect(getComputedStyle(first).backgroundColor).toBe(white);
	expect(getComputedStyle(first).color).toBe('rgb(0, 0, 0)');
});

it('does not let a conditional layer invalidate only part of the selector plan', () => {
	const { first } = list(
		`${listRules}@media screen {@layer active {article{color:red!important}}}`
	);
	expect(first.getAttributeNames().some((name) => name.startsWith('data-ad-'))).toBe(true);
});

it('keeps light text readable even when a later rule maps a brighter surface', () => {
	const { first } = list(
		`article{color:white}main:has(article) article{background:black}section{background:white}`
	);
	const read = colorReader();
	const surface = read(getComputedStyle(first).backgroundColor);
	if (!surface) throw new Error('Missing surface');
	expect(read(getComputedStyle(first).color)?.color).toEqual(
		recolor([255, 255, 255], 'text', surface.color, defaults)
	);
});

it('preserves the original layer order instead of flattening layered overrides', () => {
	const { first } = list(`${listRules}@layer colors { article {background:red!important} }`);
	expect(getComputedStyle(first).backgroundColor).not.toBe(dark);
});

it.each([
	'background-image:linear-gradient(white,red)',
	'opacity:0.5',
	'mask-image:linear-gradient(white,red)',
	'mix-blend-mode:multiply',
])('keeps author pairs for %s', (effect) => {
	const { first, middle } = list(
		`${listRules}article:nth-child(2){${effect}}article.hot{background:red}`
	);
	first.className = 'hot';
	expect(getComputedStyle(first).backgroundColor).toBe(red);
	expect(getComputedStyle(middle).backgroundColor).toBe(white);
	expect(getComputedStyle(middle).color).toBe('rgb(0, 0, 0)');
});
