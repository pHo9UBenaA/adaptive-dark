import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);

it('publishes rendering settings only after activation and clears them on rollback', () => {
	const publish = vi.fn();
	const parent = createPage(document, publish);
	const fixed = { ...defaults, colorStrategy: 'fixed' as const, additionalCorrections: false };
	parent.apply(fixed);
	expect(publish).toHaveBeenCalledExactlyOnceWith(fixed);
	parent.restore();
	expect(publish).toHaveBeenLastCalledWith();
	publish.mockClear();
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementationOnce(() => {
		throw new Error('Failed publication');
	});
	expect(() => parent.apply(fixed)).toThrow('Failed publication');
	expect(publish).toHaveBeenCalledExactlyOnceWith();
});

it('isolates screen rules, deduplicates siblings and preserves foreign sheets', async () => {
	const other = new CSSStyleSheet();
	document.adoptedStyleSheets.push(other);
	try {
		const card = document.createElement('div');
		card.style.cssText = 'background:white;border:1px solid silver';
		const twin = card.cloneNode();
		const span = document.createElement('span');
		const video = document.createElement('video');
		document.body.style.backgroundColor = 'white';
		document.body.append(card, twin, span, video);
		page.apply(defaults);
		const first = document.adoptedStyleSheets.at(-1);
		expect(first?.media.mediaText).toBe('screen');
		expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
		expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(23, 24, 28)');
		expect(getComputedStyle(card).backgroundColor).toBe('rgb(35, 38, 47)');
		expect(getComputedStyle(span).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		expect(video.getAttributeNames()).toEqual([]);
		expect(card.isEqualNode(twin)).toBe(true);
		for (const side of ['top', 'left', 'right', 'bottom'])
			expect(getComputedStyle(card).getPropertyValue(`border-${side}-color`)).not.toBe(
				'rgb(192, 192, 192)'
			);
		const ruleCount = first?.cssRules.length;
		page.apply(defaults);
		expect(document.adoptedStyleSheets.at(-1)?.cssRules.length).toBe(ruleCount);
		expect(document.adoptedStyleSheets).toHaveLength(3);
		expect(getComputedStyle(card).backgroundColor).toBe('rgb(35, 38, 47)');
		page.restore();
		expect(document.adoptedStyleSheets).toContain(other);
		expect(document.adoptedStyleSheets).not.toContain(first);
		expect(document.adoptedStyleSheets).toEqual([other]);
		card.className = 'changed';
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		expect(card.getAttributeNames().sort()).toEqual(['class', 'style']);
	} finally {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
			(sheet) => sheet !== other
		);
	}
});

it('resamples theme selectors, CSS text and newly added styles', async () => {
	const box = document.createElement('div');
	document.body.append(box);
	page.apply(defaults);
	const style = document.createElement('style');
	style.textContent = 'body>div{background:white}';
	document.body.append(style);
	const color = () => getComputedStyle(box).backgroundColor;
	await vi.waitFor(() => expect(color()).toBe('rgb(35, 38, 47)'));
	style.textContent = `
		body > div { background: blue }
		body > div.hot { background: red }
		body > div[data-theme] { background: green }
		body > div[hidden] { background: white }
	`;
	await vi.waitFor(() => expect(color()).not.toBe('rgb(35, 38, 47)'));
	for (const [key, value] of [
		['class', 'hot'],
		['data-theme', 'mint'],
		['hidden', ''],
	] as const) {
		const previous = color();
		box.setAttribute(key, value);
		await vi.waitFor(() => expect(color()).not.toBe(previous));
	}
	expect(color()).toBe('rgb(35, 38, 47)');
});

it('preserves transparency and image descendants and releases detached trees', async () => {
	expect(page.dark()).toBe(false);
	const container = document.createElement('section');
	container.style.cssText = 'color:transparent;border:1px solid transparent';
	const photo = document.createElement('div');
	photo.style.backgroundImage = 'linear-gradient(white,red)';
	photo.append(document.createElement('span'));
	container.append(photo);
	document.body.append(container);
	page.apply(defaults);
	expect(getComputedStyle(container).color).toBe('rgba(0, 0, 0, 0)');
	expect(photo.firstElementChild?.getAttributeNames()).toEqual([]);
	const style = document.createElement('style');
	document.body.append(style);
	style.textContent = 'section{padding:1em}';
	container.remove();
	await vi.waitFor(() => expect(container.getAttributeNames()).toEqual(['style']));
});

it('reclaims retired rules without dropping a shared survivor after repeated route changes', async () => {
	const keep = document.createElement('section');
	keep.style.background = 'white';
	document.body.append(keep);
	page.apply(defaults);
	const sheet = document.adoptedStyleSheets.at(-1);
	const initial = sheet?.cssRules.length;
	for (let i = 0; i < 3; i++) {
		const route = document.createElement('main');
		route.style.backgroundColor = `rgb(10, ${i * 60}, 200)`;
		const twin = document.createElement('section');
		twin.style.background = 'white';
		route.append(twin);
		document.body.append(route);
		await vi.waitFor(() =>
			expect(getComputedStyle(twin).backgroundColor).toBe('rgb(35, 38, 47)')
		);
		route.remove();
		await vi.waitFor(() => expect(sheet?.cssRules.length).toBe(initial));
		expect(getComputedStyle(keep).backgroundColor).toBe('rgb(35, 38, 47)');
	}
});

it('converts new rows before the next frame and unbinds rows moved under media', async () => {
	page.apply(defaults);
	const row = document.createElement('div');
	row.style.background = 'white';
	const video = document.createElement('video');
	document.body.append(row, video);
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(getComputedStyle(row).backgroundColor).toBe('rgb(35, 38, 47)');
	video.append(row);
	await vi.waitFor(() => expect(row.getAttributeNames()).toEqual(['style']));
});

it('batches sibling additions before binding any output rules', async () => {
	page.apply(defaults);
	const first = document.createElement('div');
	const second = document.createElement('div');
	first.style.backgroundColor = 'var(--color,white)';
	second.style.backgroundColor = 'var(--color,red)';
	const read = vi.spyOn(window, 'getComputedStyle');
	const write = vi.spyOn(first, 'setAttribute');
	document.body.append(first, second);
	await vi.waitFor(() => expect(write).toHaveBeenCalled());
	expect(read.mock.invocationCallOrder.at(-1)).toBeLessThan(
		write.mock.invocationCallOrder[0] ?? 0
	);
});

it('rolls back failed stylesheet updates', () => {
	vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementationOnce(() => {
		throw new Error('blocked');
	});
	expect(() => page.apply(defaults)).toThrow('blocked');
});

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	document.body.removeAttribute('style');
});

it('uses a removable sheet and respects edits made while active', async () => {
	document.body.style.background = 'white';
	const card = document.createElement('article');
	card.style.cssText = 'background:white;color:#112233;border:1px solid silver';
	const img = document.createElement('img');
	card.append(img);
	document.body.append(card);
	expect(page.dark()).toBe(false);
	page.apply(defaults);
	const initial = getComputedStyle(card).backgroundColor;
	expect(initial).not.toBe('rgb(255, 255, 255)');
	expect(getComputedStyle(img).filter).toBe('none');
	expect(getComputedStyle(card).borderTopColor).not.toBe('rgb(192, 192, 192)');
	const added = document.createElement('p');
	added.style.color = 'black';
	card.append(added);
	await vi.waitFor(() => expect(getComputedStyle(added).color).not.toBe('rgb(0, 0, 0)'));
	card.style.backgroundColor = 'orange';
	await vi.waitFor(() => expect(getComputedStyle(card).backgroundColor).not.toBe(initial));
	page.restore();
	expect(getComputedStyle(card).backgroundColor).toBe('rgb(255, 165, 0)');
	expect(getComputedStyle(added).color).toBe('rgb(0, 0, 0)');
	expect(card.getAttributeNames()).toEqual(['style']);
});

it('detects native dark surfaces and preserves background photos', () => {
	document.body.style.backgroundColor = 'black';
	expect(page.dark()).toBe(true);
	const photo = document.createElement('div');
	photo.style.backgroundImage = 'url("data:,")';
	document.body.append(photo);
	page.apply({ ...defaults, oled: true });
	expect(getComputedStyle(photo).backgroundImage).toContain('data:');
	expect(getComputedStyle(document.documentElement).backgroundColor).toBe('rgb(0, 0, 0)');
});
