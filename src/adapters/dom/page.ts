import { luminance } from '../../domain/palette';
import { black, white, renderingPolicy } from '../../domain/rendering';
import { blend } from '../../domain/theme';
import type { Page, Rendering } from '../../ports/page';
import { colorReader } from './colors';
import { createPatternReader } from './pattern';
import { rollbackOnError } from './rollback';
import { renderRules } from './rule-rendering';
import { watchStylesheets } from './stylesheets';
import { transitionTargets } from './transitions';

// SPA navigation often updates the title and script tags without changing the theme.
function mayChangeTheme(record: MutationRecord) {
	const target = record.target instanceof Element ? record.target : record.target.parentElement;
	if (target instanceof HTMLTitleElement || target instanceof HTMLScriptElement) return false;
	if (!(target instanceof HTMLHeadElement)) return true;
	return [...record.addedNodes, ...record.removedNodes].some(
		(node) => !(node instanceof HTMLTitleElement || node instanceof HTMLScriptElement)
	);
}

export function createPage(doc: Document, publish?: (active?: Rendering) => void): Page {
	const attribute = `data-ad-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
	const sheet = new CSSStyleSheet({ media: 'screen' });
	const patterns = createPatternReader(doc);
	let rendering: ReturnType<typeof renderRules> | undefined;
	let theme: MutationObserver | undefined;
	let refreshFrame = 0;
	let refreshTheme: (() => void) | undefined;
	let stopSheets: (() => void) | undefined;

	const guard = rollbackOnError(restore);
	function watchTheme(refresh: () => void, strategy?: Rendering['colorStrategy']) {
		theme?.disconnect();
		cancelAnimationFrame(refreshFrame);
		if (!rendering) {
			stopSheets?.();
			stopSheets = renderingPolicy({ colorStrategy: strategy }).selectors
				? watchStylesheets(doc, () => [doc], sheet, refresh, guard)
				: undefined;
		}
		refreshTheme = refresh;
		theme = new MutationObserver((records) => {
			if (!records.some(mayChangeTheme)) return;
			cancelAnimationFrame(refreshFrame);
			refreshFrame = requestAnimationFrame(guard(refresh));
		});
		const options = {
			attributes: true,
			attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'],
		};
		theme.observe(doc.documentElement, { ...options, childList: true });
		theme.observe(doc.body, options);
		theme.observe(doc.head, { childList: true, subtree: true, characterData: true });
	}

	function resetOutput() {
		stopSheets?.();
		stopSheets = undefined;
		refreshTheme = undefined;
		theme?.disconnect();
		cancelAnimationFrame(refreshFrame);
		rendering?.stop();
		rendering = undefined;
	}

	function restore() {
		patterns.stop();
		resetOutput();
		publish?.();
	}

	function apply(tuning: Rendering) {
		resetOutput();
		const policy = renderingPolicy(tuning);
		if (!policy.corrections) patterns.stop();
		function refresh() {
			if (refreshTheme) refreshTheme();
			else apply(tuning);
		}
		try {
			const active = renderRules({
				doc,
				output: sheet,
				tuning,
				refresh,
				markerPrefix: attribute,
				patterns,
				guard,
				policy,
			});
			rendering = active;
			if (policy.selectors)
				stopSheets = watchStylesheets(doc, active.scopes, sheet, refresh, guard);
			publish?.(tuning);
		} catch (error) {
			restore();
			throw error;
		}
	}

	return {
		restore,
		apply,
		watchTheme,
		dark() {
			const read = colorReader();
			const root = getComputedStyle(doc.documentElement);
			const canvas = root.colorScheme === 'dark' ? black : white;
			const targets = transitionTargets(doc);
			const base = read(
				targets.get(doc.documentElement)?.get('background-color') ?? root.backgroundColor
			);
			const backdrop = base ? blend(base.color, canvas, base.alpha) : canvas;
			const body = read(
				targets.get(doc.body)?.get('background-color') ??
					getComputedStyle(doc.body).backgroundColor
			);
			return luminance(body ? blend(body.color, backdrop, body.alpha) : backdrop) < 0.18;
		},
	};
}
