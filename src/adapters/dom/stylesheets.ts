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

const widestFirst = ['document', 'siblings', 'forward', 'local'] as const;
export type MutationScope = (typeof widestFirst)[number];

function selectorScope(selector: string): MutationScope {
	if (/:has\(|:focus-within|:empty|:dir\(/.test(selector)) return 'document';
	if (/:(?:nth-last|last|only)-/.test(selector)) return 'siblings';
	// Appending after the last sibling cannot change earlier forward indices or combinators.
	return /[+~]|:(?:nth|first)-/.test(selector) ? 'forward' : 'local';
}

export function dependencies(scope: Scope, output: CSSStyleSheet) {
	const attributes = new Set([
		'id',
		'class',
		'style',
		'data-theme',
		'hidden',
		'disabled',
		'aria-selected',
		'aria-pressed',
	]);
	let opaque = false;
	let verifyPairs = false;
	const scopes = new Set<MutationScope>();
	let relatedInteraction = false;
	let containers = false;
	let generated = false;

	function visit(entries: CSSRuleList) {
		for (const rule of entries) {
			if (rule instanceof CSSContainerRule) containers = true;
			if (rule instanceof CSSStyleRule) {
				const selector = rule.selectorText;
				// These are invalidation hints only. Chrome still decides which rules win.
				const region = selectorScope(selector);
				scopes.add(region);
				relatedInteraction ||=
					region !== 'local' && /:(?:focus|hover|active|checked)/.test(selector);
				generated ||= /:(?:before|after)\b/.test(selector);
				for (const match of selector.matchAll(/\[([\w-]+)/g))
					if (match[1]) attributes.add(match[1]);
				verifyPairs ||= rule.style.cssText.includes('!important');
			}
			if (rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule)
				visit(rule.cssRules);
		}
	}
	for (const { entries } of sources(scope, output)) {
		if (entries) visit(entries);
		else opaque = true;
	}
	if (opaque) scopes.add('document');
	const mutationScope: MutationScope =
		widestFirst.find((region) => scopes.has(region)) ?? 'local';
	return {
		attributes: [...attributes],
		opaque,
		verifyPairs: opaque || verifyPairs,
		mutationScope,
		relatedInteraction: opaque || relatedInteraction,
		containers,
		generated,
	};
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
	changed?: () => boolean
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
				if (cursor !== snapshot.length || changed?.()) invalidate();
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
	}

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
