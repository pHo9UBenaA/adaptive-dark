import { expect, it, vi } from 'vitest';

import { correctionSheet } from '../../src/adapters/dom/corrections/sheet';

it('shares rules across nodes and skips clean and equivalent publications', () => {
	const scope = document.createElement('div').attachShadow({ mode: 'open' });
	const a = document.createElement('article'),
		b = document.createElement('article');
	scope.append(a, b);
	const sheet = correctionSheet(scope, 'data-test');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const read = vi.spyOn(a, 'getAttribute');
	const rule = 'color: red';
	sheet.bind(a, 'resolved', rule);
	sheet.publish();
	expect(writes).toHaveBeenCalledOnce();
	expect(writes.mock.calls[0]?.[0]).toMatch(/^\[data-test="[^"\]]+"\]\{color: red\}$/);
	read.mockClear();
	sheet.publish();
	sheet.bind(a, 'resolved', rule);
	sheet.publish();
	expect(read).not.toHaveBeenCalled();
	sheet.bind(b, 'resolved', rule);
	sheet.publish();
	expect(a.dataset.test).toBeTruthy();
	expect(b.dataset.test).toBe(a.dataset.test);
	sheet.bind(a, 'resolved', '');
	sheet.publish();
	expect(a.dataset.test).toBeUndefined();
	expect(writes).toHaveBeenCalledOnce();
	sheet.release(b);
	sheet.publish();
	expect(scope.adoptedStyleSheets).toHaveLength(0);
});

it('matches the visible palette across every two-row binding transition', () => {
	const host = document.createElement('div');
	document.body.append(host);
	const root = host.attachShadow({ mode: 'open' });
	const nodes = [document.createElement('div'), document.createElement('div')];
	root.append(...nodes);
	const sheet = correctionSheet(root, 'data-test');
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	const colors = ['', 'rgb(255, 0, 0)', 'rgb(0, 0, 255)'];
	const states = colors.flatMap((left) => colors.map((right) => [left, right]));
	function apply(state: string[]) {
		for (const [i, node] of nodes.entries()) {
			const fill = state[i];
			if (fill) sheet.bind(node, 'resolved', `background-color:${fill}`);
			else sheet.release(node);
		}
		sheet.publish();
	}
	const palette = (state: string[]) => [...new Set(state.filter(Boolean))].sort().join(';');
	try {
		for (const from of states)
			for (const to of states) {
				apply(from);
				writes.mockClear();
				apply(to);
				const changed = palette(from) !== palette(to);
				expect(writes.mock.calls.length).toBe(changed && palette(to) ? 1 : 0);
				expect(nodes.map((node) => getComputedStyle(node).backgroundColor)).toEqual(
					to.map((fill) => fill || 'rgba(0, 0, 0, 0)')
				);
			}
	} finally {
		sheet.stop();
		host.remove();
	}
});

it('suspends only sampled markers and reinstates them even on a failed read', () => {
	const root = document.createElement('div').attachShadow({ mode: 'open' });
	const sheet = correctionSheet(root, 'data-test');
	const residual = document.createElement('div'),
		effect = document.createElement('span');
	const nodes = [residual, effect];
	root.append(...nodes);
	sheet.bind(residual, 'resolved', 'color:red');
	sheet.bind(effect, 'protected', 'color:blue');
	sheet.publish();
	const before = nodes.map((node) => node.dataset.test);
	expect(() =>
		sheet.sample(
			nodes,
			() => {
				expect(residual.dataset.test).toBeUndefined();
				expect(effect.dataset.test).toBe(before[1]);
				throw new Error('read failed');
			},
			true
		)
	).toThrow('read failed');
	expect(nodes.map((node) => node.dataset.test)).toEqual(before);
	sheet.sample(nodes, () => expect(nodes.every((node) => !node.dataset.test)).toBe(true));
	expect(nodes.map((node) => node.dataset.test)).toEqual(before);
	sheet.stop();
	for (const node of nodes) expect(sheet.get(node)).toBeUndefined();
	expect(nodes.every((node) => !node.dataset.test)).toBe(true);
});
