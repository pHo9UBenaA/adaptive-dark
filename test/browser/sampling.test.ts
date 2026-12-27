import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createSampler } from '../../src/adapters/dom/sampling';

beforeEach(() => {
	vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => document.body.replaceChildren());

it('uncovers inherited author changes and reinstates every marker before returning', () => {
	const style = document.createElement('style');
	style.textContent = '[data-output]{color:white!important}';
	const group = document.createElement('div');
	const label = document.createElement('span');
	label.textContent = 'label';
	group.style.color = 'red';
	group.append(label);
	document.body.append(style, group);
	const sampler = createSampler('data-output', (node) => node.parentElement);
	sampler.record(label);
	group.dataset.output = 'parent';
	label.dataset.output = 'child';
	expect(sampler.changed()).toBe(false);
	group.style.color = 'blue';
	expect(getComputedStyle(label).color).toBe('rgb(255, 255, 255)');
	expect(sampler.changed()).toBe(true);
	expect(group.dataset.output).toBe('parent');
	expect(label.dataset.output).toBe('child');
	expect(getComputedStyle(label).color).toBe('rgb(255, 255, 255)');
});

it('waits for a visible box, including at the viewport boundaries', () => {
	const sampler = createSampler('data-output', (node) => node.parentElement);
	const row = document.createElement('div');
	row.style.cssText = 'position:fixed;height:10px;width:10px';
	document.body.append(row);
	sampler.record(row);
	row.style.color = 'red';
	row.style.top = '-10px';
	expect(sampler.changed()).toBe(false);
	row.style.top = '100vh';
	expect(sampler.changed()).toBe(false);
	row.style.top = '0';
	row.style.width = '0';
	expect(sampler.changed()).toBe(false);
	row.style.width = '1px';
	expect(sampler.changed()).toBe(true);
});

it('does not spend the visible budget walking long offscreen lists', async () => {
	const sampler = createSampler('data-output', (node) => node.parentElement);
	const row = document.createElement('div');
	row.textContent = 'visible';
	const below = document.createElement('section');
	below.style.cssText = 'position:absolute;top:200vh';
	for (let i = 0; i < 50; i++) {
		const item = document.createElement('div');
		item.textContent = 'offscreen';
		below.append(item);
	}
	document.body.append(row, below);
	for (const item of below.children) sampler.record(item);
	sampler.record(row);
	const settle = () =>
		new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	await settle();
	row.style.color = 'red';
	expect(sampler.changed()).toBe(true);
	row.style.color = '';
	below.style.top = '0';
	const first = below.firstElementChild;
	if (!(first instanceof HTMLElement)) throw new Error('Expected offscreen item');
	first.style.color = 'blue';
	await settle();
	expect(sampler.changed()).toBe(true);
	sampler.stop();
});

it('backs off after expensive style reads without delaying checked state or retaining removed controls', () => {
	const sampler = createSampler('data-output', (node) => node.parentElement);
	const input = document.createElement('input');
	input.type = 'checkbox';
	document.body.append(input);
	sampler.record(input);
	const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(10);
	const reads = vi.spyOn(input, 'getBoundingClientRect');
	expect(sampler.changed()).toBe(false);
	expect(reads).toHaveBeenCalledOnce();
	clock.mockReturnValue(410);
	expect(sampler.changed()).toBe(false);
	expect(reads).toHaveBeenCalledOnce();
	input.checked = true;
	expect(sampler.changed()).toBe(true);
	sampler.forget(input);
	expect(sampler.changed()).toBe(false);
	sampler.record(input);
	clock.mockReturnValue(10000);
	expect(sampler.changed()).toBe(false);
	expect(reads).toHaveBeenCalledTimes(2);
	sampler.stop();
});

it('checks at most twelve entries before yielding and resumes at the next one', () => {
	const sampler = createSampler('data-output', (node) => node.parentElement);
	for (let i = 0; i < 13; i++) {
		const row = document.createElement('div');
		row.textContent = 'row';
		document.body.append(row);
		sampler.record(row);
		if (i === 12) row.style.color = 'blue';
	}
	expect(sampler.changed()).toBe(false);
	expect(sampler.changed()).toBe(true);
});
