import { afterEach, expect, it } from 'vitest';

import { layers } from '../../src/adapters/dom/overlap';

function fixture() {
	const group = document.createElement('section');
	const backing = document.createElement('div');
	const label = document.createElement('span');
	group.style.cssText = 'isolation:isolate;position:relative;height:60px';
	backing.style.cssText = 'position:absolute;inset:0;background:white';
	label.style.cssText = 'position:absolute;inset:0';
	label.textContent = 'caption';
	group.append(backing, label);
	document.body.append(group);
	return { group, backing, label };
}

afterEach(() => document.body.replaceChildren());

it('requires two absolutely positioned layers and a transparent label in an isolated container', () => {
	const { group, backing, label } = fixture();
	expect(layers(group, true)?.covered).toBe(true);
	expect(layers(group)?.covered).toBe(false);
	for (const [node, css] of [
		[group, 'isolation:auto'],
		[group, 'position:static'],
		[backing, 'position:relative'],
		[label, 'position:relative'],
		[label, 'background:white'],
	] as const) {
		const original = node.style.cssText;
		node.style.cssText += css;
		expect(layers(group, true), css).toBeUndefined();
		node.style.cssText = original;
	}
	group.insertBefore(document.createElement('i'), label);
	expect(layers(group, true)).toBeUndefined();
});

it('rejects partial coverage on any edge, degenerate labels and visual effects even with matching bounds', () => {
	const { group, backing, label } = fixture();
	for (const css of [
		'left:1px',
		'right:1px',
		'top:1px',
		'bottom:1px',
		'transform:scale(1)',
		'translate:0px',
		'rotate:0deg',
		'scale:1',
		'mix-blend-mode:multiply',
		'background-image:linear-gradient(white,white)',
		'background:transparent',
		'border:1px solid',
		'visibility:hidden',
	]) {
		const original = backing.style.cssText;
		backing.style.cssText += css;
		expect(layers(group, true)?.covered, css).toBe(false);
		backing.style.cssText = original;
	}
	for (const css of ['width:0', 'height:0', 'opacity:0.9']) {
		const original = label.style.cssText;
		label.style.cssText += css;
		expect(layers(group, true)?.covered, css).toBe(false);
		label.style.cssText = original;
	}
	backing.style.inset = '-1px';
	expect(layers(group, true)?.covered).toBe(true);
});
