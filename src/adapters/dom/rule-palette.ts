import { colorTransform, luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import { colorReader } from './colors';
import { sources } from './stylesheets';

const black: RGB = [0, 0, 0];
const white: RGB = [255, 255, 255];

type PaintRole = 'page' | 'surface' | 'text';

export function needsBackdrop(style: CSSStyleDeclaration) {
	return Boolean(
		(style.backgroundImage && style.backgroundImage !== 'none') ||
		style.opacity ||
		style.maskImage ||
		style.mixBlendMode ||
		style.borderStyle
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

export function compileRules(doc: Document, output: CSSStyleSheet, tuning: Tuning) {
	const read = colorReader();
	const canvas = recolor(white, 'page', black, tuning);
	const backgrounds = new Set(['rgba(0, 0, 0, 0)', rgb(canvas)]);
	const inks = new Set<string>();
	let brightest = canvas;
	let verify = false;
	let mapped = false;
	const animated = new Set<string>();
	// A later rule may supply the surface without declaring the ink again.
	// Defer literal text conversion until all possible surfaces are known.
	const parts: Array<string | RGB> = [];

	function declaration(value: string, role: PaintRole, priority: string) {
		if (!value) return;
		const property = role === 'text' ? 'color' : 'background-color';
		const end = priority ? '!important;' : ';';
		if (value === 'currentcolor') {
			// Keep the reference live. Canvas would resolve it as black outside the element.
			verify = true;
			parts.push(`${property}:currentcolor${end}`);
			return;
		}
		if (/var\(|light-dark\(/i.test(value)) {
			verify = true;
			parts.push(`${property}:${relative(value, role, tuning)}${end}`);
		} else {
			const source = read(value);
			if (source?.alpha !== 1) {
				verify = true;
				parts.push(`${property}:${value}${end}`);
				return;
			}
			if (role === 'text') parts.push('color:', source.color, end);
			else {
				const surface = recolor(source.color, role, black, tuning);
				backgrounds.add(rgb(surface));
				if (luminance(surface) > luminance(brightest)) brightest = surface;
				parts.push(`background-color:${rgb(surface)}${end}`);
			}
		}
		mapped = true;
	}

	function collect(entries: CSSRuleList): boolean {
		for (const rule of entries) {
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
				if (!collect(rule.cssRules)) return false;
				parts.push('}');
				continue;
			}
			if (
				rule instanceof CSSFontFaceRule ||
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
			verify ||= needsBackdrop(style);
			const variable = /^var\(--[\w-]+\)$/.test(style.background);
			const fill = variable ? style.background : style.backgroundColor;
			if (!fill && !style.color) continue;
			const role = /^(html|body|:root)$/.test(selectorText) ? 'page' : 'surface';
			parts.push(`${selectorText}{`);
			declaration(style.color, 'text', style.getPropertyPriority('color'));
			declaration(
				fill,
				role,
				style.getPropertyPriority(variable ? 'background' : 'background-color')
			);
			parts.push('}');
		}
		return true;
	}

	for (const { sheet, entries } of sources(doc, output)) {
		if (sheet.disabled) continue;
		if (!entries) {
			verify = true;
			continue;
		}
		const media = sheet.media.mediaText;
		if (media) parts.push(`@media ${media}{`);
		if (!collect(entries)) return;
		if (media) parts.push('}');
	}
	if (!mapped) return;

	function ink(color: RGB) {
		const result = rgb(recolor(color, 'text', brightest, tuning));
		inks.add(result);
		return result;
	}

	const root = `:where(html){color-scheme:dark;background-color:${rgb(canvas)};color:${ink(black)}}`;
	const css = root + parts.map((part) => (typeof part === 'string' ? part : ink(part))).join('');
	return { css, verify, backgrounds, inks, animated, brightest };
}
