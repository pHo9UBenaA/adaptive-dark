import { colorTransform, recolor, type RGB, type Tuning } from '../../../domain/palette';
import {
	black,
	white,
	brighter,
	mapSurface,
	type RenderingPolicy,
} from '../../../domain/rendering';
import { colorReader, inferAccent, rgb } from '../colors';
import { visitCascade } from './cascade';
import { paintProperties, registrations, type PaintContext } from './properties';
import { sharedPalette } from './shared-palette';

type PaintRole = 'page' | 'surface' | 'text';
type DeferredInk = { color: RGB; role: 'text' | 'border' };
export type CorrectionPlan = PaintContext & {
	readonly verify: boolean;
	readonly animated: ReadonlySet<string>;
	readonly pageImage: boolean;
};

function relative(value: string, role: PaintRole, tuning: Tuning) {
	if (role === 'page' && tuning.oled) return 'black';
	const { level, slope, scale, offsetA, offsetB } = colorTransform(role, tuning);
	return `oklab(from ${value} calc(${level} - l * ${slope}) calc(a * ${scale} + ${offsetA}) calc(b * ${scale} + ${offsetB}) / alpha)`;
}

function important(priority: string) {
	return priority ? '!important;' : ';';
}

// Once the first sheet is attached, document controls no longer show their author colors.
export function basePalette(doc: Document, tuning: Tuning, policy: RenderingPolicy) {
	const palette = policy.shared ? sharedPalette(tuning, !policy.selectors) : undefined;
	const accent = palette ? undefined : inferAccent(doc, colorReader());
	const canvas = palette?.page ?? mapSurface(white, 'page', tuning, accent);
	return { palette, accent, canvas, tuning, policy };
}

export function compileRules(
	scope: Document | ShadowRoot,
	output: CSSStyleSheet,
	attribute: string,
	{ palette, accent, canvas, tuning, policy }: ReturnType<typeof basePalette>
): { css: string; corrections?: CorrectionPlan } {
	if (palette && !policy.selectors && !policy.corrections) return { css: palette.css };
	const read = colorReader();
	const properties = policy.corrections ? paintProperties(attribute) : undefined;
	const backgrounds = new Set(['rgba(0, 0, 0, 0)', rgb(canvas), ...(palette?.backgrounds ?? [])]);
	const inks = new Set<string>(palette?.inks);
	const animated = new Set<string>();
	let brightest = canvas;
	let verify = Boolean(palette);
	// Later rules can supply a surface without declaring ink again.
	const parts: Array<string | DeferredInk> = [];

	function declaration(value: string, role: PaintRole, priority: string, selector = '') {
		if (!value) return;
		const text = role === 'text';
		const property = text ? 'color' : 'background-color';
		const end = important(priority);
		if (properties)
			parts.push(`${text ? properties.authorInk : properties.authorFill}:${value}${end}`);
		if (value === 'currentcolor' || value === 'transparent') {
			verify = true;
			parts.push(`${property}:${value}${end}`);
			return;
		}
		if (palette) {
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
			const mapped = relative(value, role, tuning);
			if (text && properties) parts.push(`${properties.inkProperty}:${mapped}${end}`);
			parts.push(`${property}:${mapped}${end}`);
			return;
		}
		const source = read(value);
		if (source?.alpha !== 1) {
			verify = true;
			parts.push(`${property}:${value}${end}`);
		} else if (text) {
			const ink = { color: source.color, role } as const;
			if (properties)
				parts.push(
					`${properties.inkProperty}:`,
					ink,
					end,
					`color:var(${properties.inkProperty})${end}`
				);
			else parts.push('color:', ink, end);
		} else {
			const surface = mapSurface(source.color, role, tuning, accent);
			if (properties) backgrounds.add(rgb(surface));
			brightest = brighter(brightest, surface);
			parts.push(`background-color:${rgb(surface)}${end}`);
		}
	}

	function openStyle(rule: CSSStyleRule, layered: boolean) {
		const { style, selectorText } = rule;
		// Layered important declarations outrank the unlayered correction sheet.
		if (
			layered &&
			(style.getPropertyPriority('color') || style.getPropertyPriority('background-color'))
		) {
			verify = true;
			if (properties) parts.push(`${selectorText}{${properties.locked}:1}`);
			return false;
		}
		if (
			(style.backgroundImage && style.backgroundImage !== 'none') ||
			style.opacity ||
			style.maskImage ||
			style.mixBlendMode
		) {
			if (/::?(before|after)\b/.test(selectorText)) return false;
			verify = true;
		}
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
			return false;
		parts.push(`${selectorText}{`);
		if (reset) {
			verify = true;
			const end = important(style.getPropertyPriority('all'));
			parts.push(`background-color:${reset}${end}color:${reset}${end}`);
		}
		const role = /^(html|body|:root)$/.test(selectorText) ? 'page' : 'surface';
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
			if (color?.alpha === 1)
				parts.push(
					`${property}:`,
					{ color: color.color, role: 'border' },
					important(style.getPropertyPriority(property))
				);
		}
		return true;
	}

	function keyframes(rule: CSSKeyframesRule) {
		for (const frame of rule.cssRules) {
			if (
				frame instanceof CSSKeyframeRule &&
				(frame.style.color || frame.style.background || frame.style.backgroundColor)
			) {
				animated.add(rule.name);
				return;
			}
		}
	}
	if (policy.selectors)
		visitCascade(scope, output, {
			write: (css) => parts.push(css),
			style: openStyle,
			...(properties ? { keyframes } : {}),
			unresolved() {
				verify = true;
			},
		});

	function ink(color: RGB, role: 'text' | 'border' = 'text') {
		if (palette) return rgb(palette[role]);
		const result = rgb(recolor(color, role, brightest, tuning));
		if (properties && role === 'text') inks.add(result);
		return result;
	}
	const pageImage =
		(!palette || policy.corrections) &&
		scope instanceof Document &&
		getComputedStyle(scope.body).backgroundImage !== 'none';
	// An opaque fallback on html prevents a repeating body texture from painting the canvas.
	const root =
		scope instanceof Document && policy.selectors
			? `:where(html){color-scheme:dark;${pageImage ? '' : `background-color:${rgb(canvas)};color:${ink(black)}`}}`
			: '';
	const css =
		root +
		(palette?.css ?? '') +
		parts
			.map((part) => (typeof part === 'string' ? part : ink(part.color, part.role)))
			.join('');
	if (!properties) return { css };
	return {
		css: css + registrations(properties, ink(black)),
		corrections: {
			properties,
			verify,
			backgrounds,
			inks,
			animated,
			accent,
			canvas,
			pageImage,
			fixedPage: !policy.selectors,
		},
	};
}
