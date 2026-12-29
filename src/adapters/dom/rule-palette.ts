import { colorTransform, luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import { blend } from '../../domain/theme';
import { colorReader, inferAccent } from './colors';
import { sources } from './stylesheets';

const black: RGB = [0, 0, 0];
const white: RGB = [255, 255, 255];

type PaintRole = 'page' | 'surface' | 'text';

function needsBackdrop(style: CSSStyleDeclaration) {
	return Boolean(
		(style.backgroundImage && style.backgroundImage !== 'none') ||
		style.opacity ||
		style.maskImage ||
		style.mixBlendMode
	);
}

function relative(value: string, role: PaintRole, tuning: Tuning) {
	if (role === 'page' && tuning.oled) return 'black';
	const { level, slope, scale, warm } = colorTransform(role, tuning);
	return `oklab(from ${value} calc(${level} - l * ${slope}) calc(a * ${scale}) calc(b * ${scale} + ${warm}) / alpha)`;
}

function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

export function compileRules(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Tuning,
	attribute: string
) {
	const read = colorReader();
	const accent = inferAccent(doc, read);
	function background(source: RGB, role: 'page' | 'surface') {
		const mapped = recolor(source, role, black, tuning);
		if (
			!accent ||
			(role === 'page' && tuning.oled) ||
			Math.max(...source) - Math.min(...source) >= 12
		)
			return mapped;
		return blend(accent, mapped, (0.03 * tuning.saturation) / 100);
	}
	const canvas = background(white, 'page');
	const backgrounds = new Set(['rgba(0, 0, 0, 0)', rgb(canvas)]);
	const inks = new Set<string>();
	let brightest = canvas;
	let verify = false;
	let opaque = false;
	let mapped = false;
	const animated = new Set<string>();
	// A later rule may supply the surface without declaring the ink again.
	// Defer literal text conversion until all possible surfaces are known.
	const parts: Array<string | { color: RGB; role: 'text' | 'border' }> = [];

	function declaration(value: string, role: PaintRole, priority: string) {
		if (!value) return;
		const property = role === 'text' ? 'color' : 'background-color';
		const end = priority ? '!important;' : ';';
		// Preserve the live author pair for labels over images. Ink inherits, fill does not.
		parts.push(`--${attribute}-${property}:${value}${end}`);
		if (value === 'currentcolor') {
			// Keep the reference live. Canvas would resolve it as black outside the element.
			verify = true;
			parts.push(`${property}:currentcolor${end}`);
			return;
		}
		if (/var\(|light-dark\(/i.test(value)) {
			verify = true;
			const mappedColor = relative(value, role, tuning);
			if (role === 'text') parts.push(`--${attribute}-ink:${mappedColor}${end}`);
			parts.push(`${property}:${mappedColor}${end}`);
		} else {
			const source = read(value);
			if (source?.alpha !== 1) {
				verify = true;
				parts.push(`${property}:${value}${end}`);
				return;
			}
			if (role === 'text')
				parts.push(
					`--${attribute}-ink:`,
					{ color: source.color, role },
					end,
					`color:var(--${attribute}-ink)${end}`
				);
			else {
				const surface = background(source.color, role);
				backgrounds.add(rgb(surface));
				if (luminance(surface) > luminance(brightest)) brightest = surface;
				parts.push(`background-color:${rgb(surface)}${end}`);
			}
		}
		mapped = true;
	}

	function collect(entries: CSSRuleList, layered = false): boolean {
		for (const rule of entries) {
			// The author already established the order. Anonymous layers cannot be reopened.
			if (rule instanceof CSSLayerStatementRule) continue;
			if (rule instanceof CSSLayerBlockRule) {
				if (!/^[\w.-]+$/.test(rule.name)) return false;
				parts.push(`@layer ${rule.name}{`);
				if (!collect(rule.cssRules, true)) return false;
				parts.push('}');
				continue;
			}
			if (
				rule instanceof CSSMediaRule ||
				rule instanceof CSSSupportsRule ||
				rule instanceof CSSContainerRule
			) {
				// Container conditionText includes the optional container name.
				let group = '@container';
				if (rule instanceof CSSMediaRule) group = '@media';
				if (rule instanceof CSSSupportsRule) group = '@supports';
				parts.push(`${group} ${rule.conditionText}{`);
				if (!collect(rule.cssRules, layered)) return false;
				parts.push('}');
				continue;
			}
			if (
				rule instanceof CSSFontFaceRule ||
				rule instanceof CSSFontFeatureValuesRule ||
				rule instanceof CSSCounterStyleRule ||
				rule instanceof CSSPageRule ||
				rule instanceof CSSPropertyRule
			)
				continue;
			if (rule instanceof CSSKeyframesRule) {
				for (const frame of rule.cssRules) {
					if (
						frame instanceof CSSKeyframeRule &&
						(frame.style.color || frame.style.background || frame.style.backgroundColor)
					)
						animated.add(rule.name);
				}
				continue;
			}
			if (!(rule instanceof CSSStyleRule) || rule.cssRules.length) return false;
			const { style, selectorText } = rule;
			if (style.getPropertyValue('all')) return false;
			// Layered important declarations outrank the unlayered correction sheet.
			if (
				layered &&
				(style.getPropertyPriority('color') ||
					style.getPropertyPriority('background-color'))
			)
				return false;
			if (needsBackdrop(style) && /::?(before|after)\b/.test(selectorText)) continue;
			verify ||= needsBackdrop(style);
			const variable = /^var\(--[\w-]+\)$/.test(style.background);
			const fill = variable ? style.background : style.backgroundColor;
			if (!fill && !style.color && !style.borderColor && !style.borderStyle) continue;
			const role = /^(html|body|:root)$/.test(selectorText) ? 'page' : 'surface';
			parts.push(`${selectorText}{`);
			declaration(style.color, 'text', style.getPropertyPriority('color'));
			declaration(
				fill,
				role,
				style.getPropertyPriority(variable ? 'background' : 'background-color')
			);
			for (const side of ['top', 'right', 'bottom', 'left']) {
				const property = `border-${side}-color`;
				const value = style.getPropertyValue(property);
				if (!value || value === 'currentcolor') continue;
				const color = read(value);
				if (color?.alpha !== 1) continue;
				parts.push(
					`${property}:`,
					{ color: color.color, role: 'border' },
					style.getPropertyPriority(property) ? '!important;' : ';'
				);
			}
			parts.push('}');
		}
		return true;
	}

	for (const { sheet, entries } of sources(doc, output)) {
		if (sheet.disabled) continue;
		if (!entries) {
			opaque = true;
			verify = true;
			continue;
		}
		const media = sheet.media.mediaText;
		if (media) parts.push(`@media ${media}{`);
		if (!collect(entries)) return;
		if (media) parts.push('}');
	}
	if (!mapped && !opaque) return;

	function ink(color: RGB, role: 'text' | 'border' = 'text') {
		const result = rgb(recolor(color, role, brightest, tuning));
		if (role === 'text') inks.add(result);
		return result;
	}

	const root = `:where(html){color-scheme:dark;background-color:${rgb(canvas)};color:${ink(black)}}`;
	const css =
		root +
		parts
			.map((part) => (typeof part === 'string' ? part : ink(part.color, part.role)))
			.join('') +
		`@property --${attribute}-background-color{syntax:'*';inherits:false;initial-value:transparent}` +
		`@property --${attribute}-ink{syntax:'<color>';inherits:true;initial-value:${ink(black)}}`;
	return { css, verify, opaque, backgrounds, inks, animated, brightest };
}
