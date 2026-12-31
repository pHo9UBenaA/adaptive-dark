import type { Rendering } from '../../ports/page';
import { createPage } from './page';

// Chrome gives each extension its own isolated wrappers. No page events or DOM attributes carry settings.
const channel = Symbol.for('adaptive-dark.frames');
type FrameState = { active: Rendering | undefined; sync: (() => void) | undefined };
type FrameWindow = Window & { [channel]?: FrameState };

export function bodyReady(doc: Document) {
	return new Promise<void>((resolve) => {
		if (doc.body) return resolve();
		const observer = new MutationObserver(() => {
			if (!doc.body) return;
			observer.disconnect();
			resolve();
		});
		observer.observe(doc, { childList: true, subtree: true });
	});
}

export function framePage(win: FrameWindow, sync?: () => void) {
	const state: FrameState = { active: undefined, sync };
	win[channel] = state;
	return createPage(win.document, (active) => {
		if (state.active === active) return;
		state.active = active;
		// Native child windows exclude detached documents without retaining a listener per navigation.
		for (let i = 0; i < win.length; i++) {
			const child: FrameWindow | undefined = win[i];
			try {
				child?.[channel]?.sync?.();
			} catch {
				// Cross-origin WindowProxy access throws. A failed frame must not break its siblings.
			}
		}
	});
}

export async function followParent(win: FrameWindow) {
	const host = win.frameElement;
	if (host?.localName !== 'iframe' || host.hasAttribute('sandbox') || host.hasAttribute('srcdoc'))
		return;
	const parent: FrameWindow = win.parent;
	const owner = parent[channel];
	if (!owner || parent.location.origin !== win.location.origin) return;
	await bodyReady(win.document);
	if (win.frameElement !== host) return;
	// Register before activation: the parent can still be waiting for its permission check.
	const sync = () => {
		if (!owner.active || host.hasAttribute('sandbox') || host.hasAttribute('srcdoc'))
			page.restore();
		else page.apply(owner.active);
	};
	const page = framePage(win, sync);
	const observer = new MutationObserver(sync);
	observer.observe(host, { attributeFilter: ['sandbox', 'srcdoc'] });
	win.addEventListener('pagehide', (event) => {
		if (event.isTrusted && !event.persisted) observer.disconnect();
	});
	sync();
}
