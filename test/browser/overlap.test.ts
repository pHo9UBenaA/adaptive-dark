import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
function overlap(extra: string) {
	const group = document.createElement('section');
	group.style.cssText =
		'position:relative;isolation:isolate;height:48px;background:black;color:black';
	const backing = document.createElement('div');
	backing.style.cssText = `position:absolute;inset:0;background:white;${extra}`;
	const label = document.createElement('span');
	label.style.cssText = 'position:absolute;inset:0';
	label.textContent = 'status';
	group.append(backing, label);
	document.body.append(group);
	page.apply(defaults);
	return { group, backing, label };
}
afterEach(() => {
	page.restore();
	document.body.replaceChildren();
});

it.each([
	'width:40%',
	'clip-path:circle(10px)',
	'border-radius:10px',
	'transform:translateX(5px)',
	'z-index:-1',
	'opacity:0.5',
	'background:linear-gradient(white,red)',
	'filter:invert(1)',
	'mask-image:linear-gradient(white,black)',
])('keeps the original backing and inherited label together for %s', (extra) => {
	const { backing, label } = overlap(extra);
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 0)');
	if (!extra.startsWith('background'))
		expect(getComputedStyle(backing).backgroundColor).toBe('rgb(255, 255, 255)');
});

it('releases the label when an uncertain sibling leaves and rechecks a replacement', async () => {
	const { group, backing, label } = overlap('width:50%');
	const ink = () => getComputedStyle(label).color;
	expect(ink()).toBe('rgb(0, 0, 0)');
	backing.remove();
	await vi.waitFor(() => expect(ink()).toBe('rgb(232, 232, 232)'));
	group.prepend(backing);
	await vi.waitFor(() => expect(ink()).toBe('rgb(0, 0, 0)'));
	label.style.position = 'static';
	await vi.waitFor(() => expect(ink()).toBe('rgb(232, 232, 232)'));
});

it('rechecks a pointer-transparent backing when its coverage changes and restores both layers', async () => {
	const { backing, label } = overlap('pointer-events:none');
	const pair = () => [getComputedStyle(backing).backgroundColor, getComputedStyle(label).color];
	const original = ['rgb(255, 255, 255)', 'rgb(0, 0, 0)'];
	const dark = ['rgb(29, 29, 29)', 'rgb(232, 232, 232)'];
	expect(pair()).toEqual(dark);
	backing.style.width = '50%';
	await vi.waitFor(() => expect(pair()).toEqual(original));
	backing.style.width = '100%';
	await vi.waitFor(() => expect(pair()).toEqual(dark));
	page.restore();
	expect(pair()).toEqual(original);
});
