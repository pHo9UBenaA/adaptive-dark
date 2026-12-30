import { sources } from '../stylesheets';

type Cascade = {
	write: (css: string) => void;
	style: (rule: CSSStyleRule, layered: boolean) => boolean;
	keyframes?: (rule: CSSKeyframesRule) => void;
	unresolved: () => void;
};

// Reopen named groups in author order. Anonymous layers cannot be reopened.
export function visitCascade(
	scope: Document | ShadowRoot,
	output: CSSStyleSheet,
	visitor: Cascade
) {
	const sheets = new Map(
		Array.from(sources(scope, output), ({ sheet, entries }) => [sheet, entries])
	);
	const { write, unresolved } = visitor;

	function imported(rule: CSSImportRule) {
		const layer = rule.layerName;
		if (!rule.styleSheet || layer === '') return unresolved();
		if (layer) write(`@layer ${layer}{`);
		if (rule.supportsText) write(`@supports (${rule.supportsText}){`);
		collectSheet(rule.styleSheet, Boolean(layer));
		if (rule.supportsText) write('}');
		if (layer) write('}');
	}

	function collect(entries: CSSRuleList, layered: boolean) {
		for (const rule of entries) {
			if (rule instanceof CSSStyleRule) {
				if (!visitor.style(rule, layered)) continue;
				if (rule.cssRules.length) collect(rule.cssRules, layered);
				write('}');
			} else if (rule instanceof CSSImportRule) imported(rule);
			else if (rule instanceof CSSLayerBlockRule) {
				if (!/^[\w.-]+$/.test(rule.name)) {
					unresolved();
					continue;
				}
				write(`@layer ${rule.name}{`);
				collect(rule.cssRules, true);
				write('}');
			} else if (
				rule instanceof CSSMediaRule ||
				rule instanceof CSSSupportsRule ||
				rule instanceof CSSContainerRule
			) {
				let group = '@container';
				if (rule instanceof CSSMediaRule) group = '@media';
				if (rule instanceof CSSSupportsRule) group = '@supports';
				write(`${group} ${rule.conditionText}{`);
				collect(rule.cssRules, layered);
				write('}');
			} else if (rule instanceof CSSKeyframesRule) visitor.keyframes?.(rule);
			else if (!(
				rule instanceof CSSLayerStatementRule ||
				rule instanceof CSSFontFaceRule ||
				(typeof CSSFontFeatureValuesRule !== 'undefined' &&
					rule instanceof CSSFontFeatureValuesRule) ||
				rule instanceof CSSCounterStyleRule ||
				rule instanceof CSSPageRule ||
				rule instanceof CSSPropertyRule
			))
				unresolved();
		}
	}

	function collectSheet(sheet: CSSStyleSheet, layered: boolean) {
		if (sheet.disabled) return;
		const entries = sheets.get(sheet);
		if (!entries) return unresolved();
		const media = sheet.media.mediaText;
		if (media) write(`@media ${media}{`);
		collect(entries, layered);
		if (media) write('}');
	}
	for (const sheet of sheets.keys()) if (!sheet.ownerRule) collectSheet(sheet, false);
}
