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

it('limits geometry reads per update and stops observing layers after they return to flow', async () => {
	const observe = vi.spyOn(ResizeObserver.prototype, 'observe');
	const unobserve = vi.spyOn(ResizeObserver.prototype, 'unobserve');
	const { group, backing, label } = overlap('');
	expect(observe).toHaveBeenCalledWith(backing);
	expect(observe).toHaveBeenCalledWith(label);
	page.restore();
	for (let i = 0; i < 32; i++) document.body.append(group.cloneNode(true));
	const last = document.body.lastElementChild?.firstElementChild;
	if (!last) throw new Error('Missing last backing');
	const bounds = vi.spyOn(last, 'getBoundingClientRect');
	page.apply(defaults);
	expect(bounds).not.toHaveBeenCalled();
	expect(getComputedStyle(last).backgroundColor).toBe('rgb(255, 255, 255)');
	group.style.isolation = 'auto';
	await vi.waitFor(() => expect(unobserve).toHaveBeenCalledWith(backing));
	expect(unobserve).toHaveBeenCalledWith(label);
});

it('rechecks only the resized pair without churning observers on other layers', async () => {
	const { group, backing, label } = overlap('width:60px');
	page.restore();
	const container = document.createElement('main');
	container.style.width = '80px';
	document.body.append(container);
	container.append(group);
	const other = group.cloneNode(true);
	document.body.append(other);
	const observe = vi.spyOn(ResizeObserver.prototype, 'observe');
	const release = vi.spyOn(ResizeObserver.prototype, 'unobserve');
	page.apply(defaults);
	expect(getComputedStyle(label).color).toBe('rgb(0, 0, 0)');
	// Only layout changes on the pair itself; neither layer has a mutation.
	container.style.width = '50px';
	await vi.waitFor(() =>
		expect(getComputedStyle(backing).backgroundColor).toBe('rgb(35, 38, 47)')
	);
	expect(getComputedStyle(label).color).toBe('rgb(232, 232, 232)');
	expect(observe).toHaveBeenCalledTimes(4);
	expect(release).not.toHaveBeenCalled();
	group.remove();
	await Promise.resolve();
	expect(release).toHaveBeenCalledWith(label);
	expect(release).toHaveBeenCalledWith(backing);
	expect(release).toHaveBeenCalledTimes(2);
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
	const dark = ['rgb(35, 38, 47)', 'rgb(232, 232, 232)'];
	expect(pair()).toEqual(dark);
	backing.style.width = '50%';
	await vi.waitFor(() => expect(pair()).toEqual(original));
	backing.style.width = '100%';
	await vi.waitFor(() => expect(pair()).toEqual(dark));
	page.restore();
	expect(pair()).toEqual(original);
});
