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

it('processes animation lifecycle events in capture, locally and only while active', () => {
	const { button, sibling } = fixture();
	const reads = vi.spyOn(window, 'getComputedStyle');
	for (const type of ['animationstart', 'animationend', 'animationcancel']) {
		reads.mockClear();
		button.dispatchEvent(new AnimationEvent(type, { bubbles: false }));
		vi.advanceTimersByTime(20);
		expect(reads).toHaveBeenCalledWith(button);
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
	expect(reads).toHaveBeenCalledWith(button);
	expect(reads).not.toHaveBeenCalledWith(sibling);
	reads.mockClear();
	const added = document.createElement('div');
	list.append(added);
	await Promise.resolve();
	expect(reads).toHaveBeenCalledWith(added);
	expect(reads).not.toHaveBeenCalledWith(list);
	expect(reads).not.toHaveBeenCalledWith(sibling);
	vi.advanceTimersByTime(900);
	expect(geometry).not.toHaveBeenCalled();
});

it('batches mixed mutations and additions arriving while a frame is pending', async () => {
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
	expect(reads).toHaveBeenCalledWith(button);
	expect(reads).toHaveBeenCalledWith(added);
});

it('updates existing rows as soon as a style node is inserted or edited', async () => {
	const { sibling } = fixture();
	const style = document.createElement('style');
	style.textContent = 'article{background:white}';
	document.head.append(style);
	try {
		await Promise.resolve();
		expect(getComputedStyle(sibling).backgroundColor).toBe('rgb(29, 29, 29)');
		style.textContent = 'article{background:red}';
		await Promise.resolve();
		expect(getComputedStyle(sibling).backgroundColor).toBe('rgb(106, 0, 0)');
	} finally {
		style.remove();
	}
});
