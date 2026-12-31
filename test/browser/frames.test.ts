import { afterEach, expect, it, vi } from 'vitest';

import { bodyReady, followParent, framePage } from '../../src/adapters/dom/frames';
import { defaults } from '../../src/domain/palette';
import type { Rendering } from '../../src/ports/page';

const active = new Map<Document, Rendering>();
vi.mock('../../src/adapters/dom/page', () => ({
	createPage(doc: Document, publish: (value?: Rendering) => void) {
		return {
			apply(value: Rendering) {
				active.set(doc, value);
				publish(value);
			},
			restore() {
				active.delete(doc);
				publish();
			},
		};
	},
}));

async function child(doc = document) {
	const host = doc.createElement('iframe');
	const loaded = new Promise<void>((resolve) =>
		host.addEventListener('load', () => resolve(), { once: true })
	);
	host.src = URL.createObjectURL(
		new Blob(['<!doctype html><body>Lesson'], { type: 'text/html' })
	);
	doc.body.append(host);
	await loaded;
	URL.revokeObjectURL(host.src);
	const win = host.contentWindow;
	if (!win) throw new Error('No child window');
	return { host, win };
}

afterEach(() => {
	document.body.replaceChildren();
	active.clear();
});

it('does not start an independent settings or permission session inside an unowned test frame', async () => {
	vi.stubGlobal('chrome', {});
	await import('../../src/content');
	expect(active.size).toBe(0);
});

it('propagates only active parent output to existing and newly opened lessons', async () => {
	const top = framePage(window);
	const { host, win } = await child();
	await followParent(win);
	expect(active.size).toBe(0);
	top.apply(defaults);
	expect(active.get(win.document)).toEqual(defaults);
	const changes = vi.spyOn(active, 'set');
	top.apply(defaults);
	expect(changes).toHaveBeenCalledOnce();
	const nested = await child(win.document);
	await followParent(nested.win);
	expect(active.size).toBe(3);
	host.setAttribute('sandbox', 'allow-same-origin');
	await Promise.resolve();
	expect(active.size).toBe(1);
	host.removeAttribute('sandbox');
	await Promise.resolve();
	expect(active.size).toBe(3);
	top.restore();
	expect(active.size).toBe(0);
	top.apply({ ...defaults, oled: true });
	expect(active.get(nested.win.document)?.oled).toBe(true);
	win.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
	host.setAttribute('srcdoc', '');
	await Promise.resolve();
	expect(active.size).toBe(1);
});

it('does not bridge missing, sandboxed or inline ancestors, even with a matching descendant', async () => {
	const top = framePage(window);
	top.apply(defaults);
	const { host, win } = await child();
	const nested = await child(win.document);
	await followParent(nested.win);
	host.setAttribute('sandbox', 'allow-same-origin');
	await followParent(win);
	host.removeAttribute('sandbox');
	await Promise.resolve();
	expect(active.size).toBe(1);
	host.setAttribute('srcdoc', '');
	await followParent(win);
	host.removeAttribute('srcdoc');
	top.apply({ ...defaults, oled: true });
	expect(active.size).toBe(1);
});

it('rejects an inherited about:blank origin and disconnects only on genuine navigation', async () => {
	const top = framePage(window);
	top.apply(defaults);
	const { host, win } = await child();
	await followParent(win);
	const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
	win.dispatchEvent(new PageTransitionEvent('pagehide'));
	expect(disconnect).not.toHaveBeenCalled();
	const loaded = new Promise<void>((resolve) =>
		host.addEventListener('load', () => resolve(), { once: true })
	);
	host.src = 'about:blank';
	await loaded;
	expect(disconnect).toHaveBeenCalledOnce();
	await followParent(win);
	expect(active.has(win.document)).toBe(false);
});

it('waits through head mutations and drops frames detached before startup', async () => {
	const top = framePage(window);
	top.apply(defaults);
	const { host, win } = await child();
	const pending = followParent(win);
	host.remove();
	await pending;
	expect(active.size).toBe(1);
	const doc = document.implementation.createHTMLDocument();
	const body = doc.body;
	body.remove();
	const ready = vi.fn();
	const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
	const waiting = bodyReady(doc).then(ready);
	doc.head.append(doc.createElement('title'));
	await new Promise(requestAnimationFrame);
	expect(ready).not.toHaveBeenCalled();
	doc.documentElement.append(body);
	await waiting;
	expect(ready).toHaveBeenCalledOnce();
	expect(disconnect).toHaveBeenCalledOnce();
});
