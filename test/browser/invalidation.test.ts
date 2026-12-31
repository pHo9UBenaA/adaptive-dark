import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
function fixture() {
	vi.useFakeTimers();
	const button = document.createElement('button');
	const sibling = document.createElement('article');
	const list = document.createElement('section');
	list.append(button);
	document.body.append(sibling, list);
	page.apply(defaults);
	return { button, sibling, list };
}

afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	vi.useRealTimers();
});

it('ignores animation lifecycle events unrelated to painted keyframes', () => {
	const { button, sibling } = fixture();
	const reads = vi.spyOn(window, 'getComputedStyle');
	for (const type of ['animationstart', 'animationend', 'animationcancel']) {
		reads.mockClear();
		button.dispatchEvent(new AnimationEvent(type, { bubbles: false }));
		vi.advanceTimersByTime(20);
		expect(reads).not.toHaveBeenCalledWith(button);
		expect(reads).not.toHaveBeenCalledWith(sibling);
	}
	page.restore();
	reads.mockClear();
	button.dispatchEvent(new AnimationEvent('animationstart'));
	vi.advanceTimersByTime(20);
	expect(reads).not.toHaveBeenCalled();
});

it('does not sample readable pages or rescan unrelated rows on local interactions and insertions', async () => {
	const { button, sibling, list } = fixture();
	const geometry = vi.spyOn(sibling, 'getBoundingClientRect');
	const reads = vi.spyOn(window, 'getComputedStyle');
	button.dispatchEvent(new Event('pointerover'));
	vi.advanceTimersByTime(20);
	expect(reads).not.toHaveBeenCalledWith(button);
	expect(reads).not.toHaveBeenCalledWith(sibling);
	reads.mockClear();
	const added = document.createElement('div');
	list.prepend(added);
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalledWith(added);
	expect(reads).not.toHaveBeenCalledWith(button);
	expect(reads).not.toHaveBeenCalledWith(list);
	expect(reads).not.toHaveBeenCalledWith(sibling);
	vi.advanceTimersByTime(900);
	expect(geometry).not.toHaveBeenCalled();
});

it('bounds conversion passes across 50 insertion batches with a document-wide :has() dependency', async () => {
	const style = document.createElement('style');
	style.textContent = 'section:has(div){background:red} div{background:white}';
	document.head.append(style);
	try {
		const { list } = fixture();
		const passes = vi.spyOn(document, 'getAnimations');
		for (let batch = 0; batch < 50; batch++) {
			list.append(document.createElement('div'), document.createElement('div'));
			await Promise.resolve();
		}
		vi.advanceTimersByTime(20);
		expect(getComputedStyle(list).backgroundColor).toBe('rgb(117, 0, 0)');
		for (const row of list.querySelectorAll('div'))
			expect(getComputedStyle(row).backgroundColor).toBe('rgb(35, 38, 47)');
		expect(passes.mock.calls.length).toBeLessThanOrEqual(2);
	} finally {
		style.remove();
	}
});

it.each([false, true])(
	'finishes a burst before paint with a shadow host present: %s',
	async (shadow) => {
		const list = document.createElement('section');
		if (shadow) {
			const host = document.createElement('aside');
			host.attachShadow({ mode: 'open' });
			document.body.append(host);
		}
		const style = document.createElement('style');
		style.textContent = 'div:first-child{background:white}';
		document.body.append(style, list);
		page.apply(defaults);
		await new Promise(requestAnimationFrame);
		const first = document.createElement('div');
		list.append(first);
		await Promise.resolve();
		const reads = vi.spyOn(window, 'getComputedStyle');
		const last = document.createElement('div');
		last.style.background = 'white';
		list.append(last);
		await Promise.resolve();
		const passes = vi.spyOn(document, 'getAnimations');
		const color = await new Promise<string>((resolve) => {
			const checkpoint = new ResizeObserver(() => {
				checkpoint.disconnect();
				resolve(getComputedStyle(last).backgroundColor);
			});
			checkpoint.observe(list);
		});
		expect(color).toBe('rgb(35, 38, 47)');
		expect(reads).not.toHaveBeenCalledWith(first);
		await new Promise(requestAnimationFrame);
		expect(passes.mock.calls.length).toBeLessThanOrEqual(shadow ? 1 : 0);
	}
);

it('discards pending work if disabled during an insertion burst', async () => {
	const { list } = fixture();
	list.append(document.createElement('div'));
	await Promise.resolve();
	list.append(document.createElement('div'));
	await Promise.resolve();
	const row = document.createElement('div');
	row.style.background = 'red';
	list.append(row);
	page.restore();
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	await Promise.resolve();
	vi.advanceTimersByTime(20);
	expect(writes).not.toHaveBeenCalled();
	expect(getComputedStyle(row).backgroundColor).toBe('rgb(255, 0, 0)');
	expect(document.adoptedStyleSheets).toHaveLength(0);
});

it.each(['first-child', 'last-child'])('recolors the former %s on insertion', async (position) => {
	const style = document.createElement('style');
	style.textContent = `button{background:white}button:${position}{background:red}`;
	document.body.append(style);
	const { button, list } = fixture();
	expect(getComputedStyle(button).backgroundColor).toBe('rgb(117, 0, 0)');
	const added = document.createElement('button');
	if (position === 'first-child') list.prepend(added);
	else list.append(added);
	await Promise.resolve();
	expect(getComputedStyle(button).backgroundColor).toBe('rgb(35, 38, 47)');
	expect(getComputedStyle(added).backgroundColor).toBe('rgb(117, 0, 0)');
});

it.each([
	'button:first-child',
	'button:nth-child(odd)',
	'button:last-child',
	'.hot + button',
	'.hot ~ button',
])('keeps %s updates inside the list and matches a fresh pass', async (selector) => {
	const style = document.createElement('style');
	style.textContent = `button{background:white}${selector}{background:black}`;
	document.head.append(style);
	try {
		const { list, sibling } = fixture();
		const reads = vi.spyOn(window, 'getComputedStyle');
		const first = document.createElement('button');
		list.prepend(first);
		await Promise.resolve();
		first.className = 'hot';
		list.append(document.createElement('button'));
		await Promise.resolve();
		vi.advanceTimersByTime(20);
		expect(reads).not.toHaveBeenCalledWith(sibling);
		const colors = () =>
			Array.from(list.children, (row) => getComputedStyle(row).backgroundColor);
		const incremental = colors();
		page.apply(defaults);
		expect(colors()).toEqual(incremental);
	} finally {
		style.remove();
	}
});

it.each([false, true])(
	'updates the accent when a sibling rule changes with shadow host present: %s',
	async (shadow) => {
		if (shadow) {
			const host = document.createElement('aside');
			host.attachShadow({ mode: 'open' });
			document.body.append(host);
		}
		const style = document.createElement('style');
		style.textContent = 'article{background:white} button:nth-child(odd){background:red}';
		document.head.append(style);
		try {
			const { list, sibling } = fixture();
			const original = getComputedStyle(sibling).backgroundColor;
			list.append(document.createElement('button'), document.createElement('button'));
			await Promise.resolve();
			const incremental = getComputedStyle(sibling).backgroundColor;
			expect(incremental).not.toBe(original);
			page.apply(defaults);
			expect(getComputedStyle(sibling).backgroundColor).toBe(incremental);
		} finally {
			style.remove();
		}
	}
);

it('leaves mixed class changes and plain insertions to Chrome across frames', async () => {
	const { button, list } = fixture();
	const reads = vi.spyOn(window, 'getComputedStyle');
	button.className = 'updated';
	list.append(document.createElement('span'));
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalledWith(button);
	const added = document.createElement('div');
	list.append(added);
	await Promise.resolve();
	expect(reads).not.toHaveBeenCalledWith(added);
	vi.advanceTimersByTime(20);
	expect(reads).not.toHaveBeenCalledWith(button);
	expect(reads).not.toHaveBeenCalledWith(added);
});

it('updates existing rows as soon as a style node is inserted or edited', async () => {
	const { sibling } = fixture();
	const style = document.createElement('style');
	style.textContent = 'article{background:white}';
	document.head.append(style);
	try {
		await Promise.resolve();
		expect(getComputedStyle(sibling).backgroundColor).toBe('rgb(35, 38, 47)');
		style.textContent = 'article{background:red}';
		await Promise.resolve();
		expect(getComputedStyle(sibling).backgroundColor).toBe('rgb(117, 0, 0)');
	} finally {
		style.remove();
	}
});
