type Scope = Document | ShadowRoot;

function rules(sheet: CSSStyleSheet) {
	try {
		return sheet.cssRules;
	} catch (error) {
		if (error instanceof DOMException && error.name === 'SecurityError') return undefined;
		throw error;
	}
}

// Unreadable sheets and imports can hide important declarations. Verify their effects
// after applying the output instead of trying to reconstruct the cascade.
export function needsPairCheck(scope: Scope, output: CSSStyleSheet) {
	for (const sheet of [...scope.styleSheets, ...scope.adoptedStyleSheets]) {
		if (sheet === output) continue;
		const entries = rules(sheet);
		if (!entries) return true;
		for (const rule of entries) {
			if (rule instanceof CSSImportRule || rule.cssText.includes('!important')) return true;
		}
	}
	return false;
}

// CSSOM edits have no DOM mutation record. Rule counts alone miss declaration changes.
function* inputs(scopes: Iterable<Scope>, output: CSSStyleSheet) {
	for (const scope of scopes) {
		yield scope;
		for (const sheet of [...scope.styleSheets, ...scope.adoptedStyleSheets]) {
			if (sheet === output) continue;
			yield sheet;
			yield sheet.disabled;
			yield sheet.media.mediaText;
			for (const rule of rules(sheet) ?? []) yield rule.cssText;
		}
		yield scope.adoptedStyleSheets.includes(output);
	}
}

export function watchStylesheets(
	doc: Document,
	scopes: () => Iterable<Scope>,
	output: CSSStyleSheet,
	refresh: () => void
) {
	const controller = new AbortController();
	const options = { signal: controller.signal };
	let timer = 0;
	let frame = 0;
	let snapshot = [...inputs(scopes(), output)];
	let cursor = 0;
	let scan = inputs(scopes(), output);

	function invalidate() {
		if (doc.hidden || frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			snapshot = [...inputs(scopes(), output)];
			cursor = 0;
			scan = inputs(scopes(), output);
			refresh();
		});
	}

	function check() {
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
			if (cursor % 128 === 0 && performance.now() >= deadline) break;
		}
	}

	function visibility() {
		clearInterval(timer);
		if (!doc.hidden) {
			timer = window.setInterval(check, 400);
			invalidate();
		} else {
			cancelAnimationFrame(frame);
			frame = 0;
		}
	}

	if (!doc.hidden) timer = window.setInterval(check, 400);
	doc.addEventListener('visibilitychange', visibility, options);
	window.addEventListener('resize', invalidate, options);
	return () => {
		controller.abort();
		clearInterval(timer);
		cancelAnimationFrame(frame);
	};
}
