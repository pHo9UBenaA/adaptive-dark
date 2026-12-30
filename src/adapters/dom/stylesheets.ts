import type { Guard } from './rollback';

type Scope = Document | ShadowRoot;

function rules(sheet: CSSStyleSheet) {
	try {
		return sheet.cssRules;
	} catch (error) {
		if (error instanceof DOMException && error.name === 'SecurityError') return undefined;
		throw error;
	}
}

const owned = new WeakSet<CSSStyleSheet>();

export function auxiliarySheet() {
	const sheet = new CSSStyleSheet({ media: 'screen' });
	owned.add(sheet);
	return sheet;
}

export function* sources(scope: Scope, output: CSSStyleSheet) {
	const sheets = new Set([...scope.styleSheets, ...scope.adoptedStyleSheets]);
	sheets.delete(output);
	for (const sheet of sheets) {
		if (owned.has(sheet)) continue;
		const entries = rules(sheet);
		yield { sheet, entries };
		// Imports precede style rules. Their CSS text contains the URL, not the imported declarations.
		for (const rule of entries ?? []) {
			if (rule instanceof CSSImportRule && rule.styleSheet) sheets.add(rule.styleSheet);
			else if (!(rule instanceof CSSLayerStatementRule)) break;
		}
	}
}

// CSSOM edits have no DOM mutation record. Rule counts alone miss declaration changes.
function* inputs(scopes: Iterable<Scope>, output: CSSStyleSheet) {
	for (const scope of scopes) {
		yield scope;
		for (const { sheet, entries } of sources(scope, output)) {
			yield sheet;
			yield sheet.disabled;
			yield sheet.media.mediaText;
			for (const rule of entries ?? []) yield rule.cssText;
		}
		yield scope.adoptedStyleSheets.includes(output);
	}
}

export function watchStylesheets(
	doc: Document,
	scopes: () => Iterable<Scope>,
	output: CSSStyleSheet,
	refresh: () => void,
	guard: Guard
) {
	const controller = new AbortController();
	const options = { signal: controller.signal };
	let timer = 0;
	let frame = 0;
	let snapshot = [...inputs(scopes(), output)];
	let cursor = 0;
	let scan = inputs(scopes(), output);

	const rebuild = guard(() => {
		frame = 0;
		refresh();
		// A session refresh normally replaces this watcher and its snapshot.
		if (controller.signal.aborted) return;
		snapshot = [...inputs(scopes(), output)];
		cursor = 0;
		scan = inputs(scopes(), output);
	});
	function invalidate() {
		if (!doc.hidden && !frame) frame = requestAnimationFrame(rebuild);
	}

	const check = guard(() => {
		const deadline = performance.now() + 1;
		while (!frame) {
			const next = scan.next();
			if (next.done) {
				if (cursor !== snapshot.length) invalidate();
				cursor = 0;
				scan = inputs(scopes(), output);
				break;
			}
			if (next.value !== snapshot[cursor++]) invalidate();
			if (cursor % 128 === 0 && performance.now() >= deadline) {
				// Yield to the next frame, not an entire polling period per slice.
				timer = window.setTimeout(check, 16);
				return;
			}
		}
		timer = window.setTimeout(check, 400);
	});

	function visibility() {
		clearTimeout(timer);
		if (!doc.hidden) {
			timer = window.setTimeout(check, 400);
			invalidate();
		} else {
			cancelAnimationFrame(frame);
			frame = 0;
		}
	}

	if (!doc.hidden) timer = window.setTimeout(check, 400);
	doc.addEventListener('visibilitychange', visibility, options);
	window.addEventListener('resize', invalidate, options);
	return () => {
		controller.abort();
		clearTimeout(timer);
		cancelAnimationFrame(frame);
	};
}
