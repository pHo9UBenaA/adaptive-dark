import { colorTransform, luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import { blend } from '../../domain/theme';
import type { Rendering } from '../../ports/page';
import { colorReader, inferAccent } from './colors';
import { rgb, sharedPalette } from './shared-palette';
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

export function compileRules(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Rendering,
	attribute: string,
	scope: Document | ShadowRoot = doc
) {
	const read = colorReader();
	const fixed = tuning.colorStrategy === 'fixed';
	const adaptive = (tuning.colorStrategy ?? 'adaptive') === 'adaptive';
	const extras = tuning.additionalCorrections !== false;
	const palette = adaptive ? undefined : sharedPalette(tuning, fixed);
	const accent = adaptive ? inferAccent(doc, read) : undefined;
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
	const canvas = palette?.page ?? background(white, 'page');
	const backgrounds = new Set(['rgba(0, 0, 0, 0)', rgb(canvas), ...(palette?.backgrounds ?? [])]);
	const inks = new Set<string>(palette?.inks);
	let brightest = canvas;
	let verify = Boolean(palette);
	const locked = `--${attribute}-locked`;
	const animated = new Set<string>();
	// A later rule may supply the surface without declaring the ink again.
	// Defer literal text conversion until all possible surfaces are known.
	const parts: Array<string | { color: RGB; role: 'text' | 'border' }> = [];

	function declaration(value: string, role: PaintRole, priority: string, selector = '') {
		if (!value) return;
		const property = role === 'text' ? 'color' : 'background-color';
		const end = priority ? '!important;' : ';';
		// Preserve the live author pair for labels over images. Ink inherits, fill does not.
		if (extras) parts.push(`--${attribute}-${property}:${value}${end}`);
		if (value === 'currentcolor' || value === 'transparent') {
			// Keep the reference live. Canvas would resolve it as black outside the element.
			verify = true;
			parts.push(`${property}:${value}${end}`);
			return;
		}
		if (palette) {
			// Preserve live transparency without using the site's hue or lightness.
			const feedback =
				role === 'surface' && /:(?:has|hover|active|checked|focus|target)\b/.test(selector);
			const color = feedback ? palette.selected : palette[role];
			const mapped =
				/^(?:var|light-dark)\(/i.test(value) || read(value)?.alpha !== 1
					? `rgb(from ${value} ${color.join(' ')} / alpha)`
					: rgb(color);
			parts.push(`${property}:${mapped}${end}`);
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
	}

	const sheets = new Map(
		Array.from(fixed ? [] : sources(scope, output), ({ sheet, entries }) => [sheet, entries])
	);
	function collect(entries: CSSRuleList, layered = false) {
		for (const rule of entries) {
			// Expand imports in author order without fetching or serializing the URL.
			if (rule instanceof CSSImportRule) {
				const layer = rule.layerName;
				if (!rule.styleSheet || layer === '') {
					verify = true;
					continue;
				}
				if (layer) parts.push(`@layer ${layer}{`);
				if (rule.supportsText) parts.push(`@supports (${rule.supportsText}){`);
				collectSheet(rule.styleSheet, Boolean(layer));
				if (rule.supportsText) parts.push('}');
				if (layer) parts.push('}');
				continue;
			}
			// The author already established the order. Anonymous layers cannot be reopened.
			if (rule instanceof CSSLayerStatementRule) continue;
			if (rule instanceof CSSLayerBlockRule) {
				if (!/^[\w.-]+$/.test(rule.name)) {
					verify = true;
					continue;
				}
				parts.push(`@layer ${rule.name}{`);
				collect(rule.cssRules, true);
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
				collect(rule.cssRules, layered);
				parts.push('}');
				continue;
			}
			if (
				rule instanceof CSSFontFaceRule ||
				(typeof CSSFontFeatureValuesRule !== 'undefined' &&
					rule instanceof CSSFontFeatureValuesRule) ||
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
			if (!(rule instanceof CSSStyleRule)) {
				verify = true;
				continue;
			}
			const { style, selectorText } = rule;
			// Layered important declarations outrank the unlayered correction sheet.
			if (
				layered &&
				(style.getPropertyPriority('color') ||
					style.getPropertyPriority('background-color'))
			) {
				verify = true;
				parts.push(`${selectorText}{${locked}:1}`);
				continue;
			}
			if (needsBackdrop(style) && /::?(before|after)\b/.test(selectorText)) continue;
			verify ||= needsBackdrop(style);
			const variable = /^var\(--[\w-]+\)$/.test(style.background);
			const fill = variable ? style.background : style.backgroundColor;
			const reset = style.getPropertyValue('all');
			if (
				!fill &&
				!style.color &&
				!style.borderColor &&
				!style.borderStyle &&
				!reset &&
				!rule.cssRules.length
			)
				continue;
			const role = /^(html|body|:root)$/.test(selectorText) ? 'page' : 'surface';
			parts.push(`${selectorText}{`);
			if (reset) {
				verify = true;
				const end = style.getPropertyPriority('all') ? '!important;' : ';';
				parts.push(`background-color:${reset}${end}color:${reset}${end}`);
			}
			declaration(style.color, 'text', style.getPropertyPriority('color'));
			declaration(
				fill,
				role,
				style.getPropertyPriority(variable ? 'background' : 'background-color'),
				selectorText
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
			if (rule.cssRules.length) collect(rule.cssRules, layered);
			parts.push('}');
		}
	}

	function collectSheet(sheet: CSSStyleSheet, layered = false) {
		if (sheet.disabled) return;
		const entries = sheets.get(sheet);
		if (!entries) {
			verify = true;
			return;
		}
		const media = sheet.media.mediaText;
		if (media) parts.push(`@media ${media}{`);
		collect(entries, layered);
		if (media) parts.push('}');
	}
	for (const sheet of sheets.keys()) if (!sheet.ownerRule) collectSheet(sheet);

	function ink(color: RGB, role: 'text' | 'border' = 'text') {
		if (palette) return rgb(palette[role]);
		const result = rgb(recolor(color, role, brightest, tuning));
		if (role === 'text') inks.add(result);
		return result;
	}

	const pageImage =
		(!fixed || extras) &&
		scope === doc &&
		getComputedStyle(doc.body).backgroundImage !== 'none';
	const root =
		scope === doc && !palette
			? `:where(html){color-scheme:dark;${pageImage ? '' : `background-color:${rgb(canvas)};color:${ink(black)}`}}`
			: '';
	const css =
		(palette?.css ?? root) +
		parts
			.map((part) => (typeof part === 'string' ? part : ink(part.color, part.role)))
			.join('') +
		(extras
			? `@property ${locked}{syntax:'*';inherits:false;initial-value:0}` +
				`@property --${attribute}-background-color{syntax:'*';inherits:false;initial-value:transparent}` +
				`@property --${attribute}-ink{syntax:'<color>';inherits:true;initial-value:${ink(black)}}`
			: '');
	return {
		css,
		adaptive,
		verify,
		backgrounds,
		inks,
		animated,
		brightest,
		accent,
		locked,
		canvas,
		pageImage,
	};
}

export type RulePlan = ReturnType<typeof compileRules>;
