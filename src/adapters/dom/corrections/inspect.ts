import { recolor, type RGB, type Tuning } from '../../../domain/palette';
import { black, correctedInk, isDark, readableOpacity } from '../../../domain/rendering';
import { blend, textOpacity } from '../../../domain/theme';
import { colorReader, rgb, type ColorReader } from '../colors';
import type { createPatternReader } from '../pattern';
import type { PaintContext } from '../styles/properties';
import { elevatedSelector, isolated, plainInline, type Backdrop } from './inputs';
import { createPainter } from './paint';
import { correctionSheet } from './sheet';

const excluded = 'img,video,canvas,svg,iframe,object,embed,picture,script,style,link,meta,head';

export function createCorrections(
	scope: Document | ShadowRoot,
	plan: PaintContext,
	tuning: Tuning,
	readPattern: ReturnType<typeof createPatternReader>['read'],
	animations: ReadonlySet<HTMLElement>
) {
	const doc = scope instanceof Document ? scope : scope.ownerDocument;
	const { attribute, inkProperty, authorInk, authorFill, locked } = plan.properties;
	const output = correctionSheet(scope, attribute);
	const { bind, release, get } = output;
	const paint = createPainter(tuning, plan.accent, readPattern);

	function backing(node: Element): Backdrop {
		for (let parent = node.parentElement; parent; parent = parent.parentElement) {
			const background = get(parent)?.background;
			if (background) return background;
		}
		return plan.canvas;
	}

	function protect(node: HTMLElement, isolated = false) {
		const pair: string[] = [];
		if (node.style.color) pair.push(`${authorInk}:${node.style.color}`);
		if (!node.style.color) pair.push(`color:var(${authorInk},black)!important`);
		if (!node.style.backgroundColor)
			pair.push(`background-color:var(${authorFill},transparent)!important`);
		bind(node, 'protected', pair.join(';'), isolated ? 'isolated' : 'unknown');
	}

	function originalInk(node: HTMLElement, style: CSSStyleDeclaration) {
		if (node.style.color) return style.color;
		const declared = style.getPropertyValue(authorInk);
		if (declared) return declared;
		for (let parent = node.parentElement; parent; parent = parent.parentElement) {
			if (parent.style.color) return parent.style.color;
		}
		return 'black';
	}

	function exceptional(node: HTMLElement, style: CSSStyleDeclaration, inherited: Backdrop) {
		// Fixed CSS already blends page images. Image protection would undo its opaque fill.
		if (plan.fixedPage && (node === doc.body || node === doc.documentElement))
			return release(node);
		const mapped =
			!node.style.backgroundColor &&
			!node.style.background &&
			plan.backgrounds.has(style.backgroundColor);
		const fill = mapped
			? style.getPropertyValue(authorFill) || 'transparent'
			: style.backgroundColor;
		const result = paint(node, inherited, {
			style,
			author: { fill, ink: originalInk(node, style) },
		});
		if (typeof result.background === 'string') {
			protect(node, result.background === 'isolated');
			return;
		}
		let rule = result.rule;
		if (
			!node.style.color &&
			style.backgroundImage === 'none' &&
			typeof inherited !== 'string'
		) {
			// A background-only correction must not pin a foreground selected by :hover.
			rule = rule
				.split(';')
				.filter((part) => !part.startsWith('color:'))
				.join(';');
		}
		// CSS can remove a gradient without touching the inline declaration.
		const selectorImage = style.backgroundImage !== 'none' && !node.style.backgroundImage;
		bind(node, selectorImage ? 'resolved' : 'exception', rule, result.background);
	}

	function literal(node: HTMLElement, base: RGB) {
		const read = colorReader();
		const rules: string[] = [];
		const style = node.style;
		let background = base;
		function map(property: string, role: 'page' | 'surface' | 'text' | 'border') {
			const value = style.getPropertyValue(property);
			if (!value) return;
			const source = read(value);
			if (!source) return;
			const color = recolor(source.color, role, background, tuning);
			const alpha =
				role === 'text' ? textOpacity(color, background, source.alpha) : source.alpha;
			rules.push(`${property}:rgb(${color.join(' ')} / ${alpha})!important`);
			if (role === 'page' || role === 'surface') background = blend(color, base, alpha);
		}
		map(
			'background-color',
			node === doc.body || node === doc.documentElement ? 'page' : 'surface'
		);
		map('color', 'text');
		for (const side of ['top', 'right', 'bottom', 'left'])
			map(`border-${side}-color`, 'border');
		bind(node, 'literal', rules.join(';'), background);
	}

	function inspect(node: HTMLElement) {
		const kind = get(node)?.kind;
		if (node.closest(excluded)) return release(node);
		const inherited = backing(node);
		if (inherited === 'isolated') return protect(node, true);
		const elevated = node.matches(elevatedSelector);
		if (!kind && !elevated && !node.hasAttribute('style')) return;
		const inline = node.style;
		const effect = inline.backgroundImage && inline.backgroundImage !== 'none';
		if (
			!effect &&
			!elevated &&
			!inline.color &&
			!inline.backgroundColor &&
			!inline.background &&
			!inline.borderStyle &&
			!inline.opacity &&
			!inline.maskImage &&
			!inline.mixBlendMode
		) {
			if (kind === 'exception' || kind === 'protected' || kind === 'literal') release(node);
			return;
		}
		if (typeof inherited !== 'string' && !plan.accent && plainInline(node))
			return literal(node, inherited);
		const style = getComputedStyle(node);
		exceptional(node, style, inherited);
	}

	function resolve(node: HTMLElement, read: ColorReader, ink: string, base: RGB, fill?: string) {
		const rule: string[] = [];
		let background = base;
		if (fill) {
			const source = read(fill);
			if (!source) return release(node);
			const role = node === doc.body || node === doc.documentElement ? 'page' : 'surface';
			const surface = recolor(source.color, role, base, tuning);
			background = blend(surface, base, source.alpha);
			rule.push(`background-color:rgb(${surface.join(' ')} / ${source.alpha})!important`);
		}
		const text = read(ink);
		const replacement = text && correctedInk(text, background, tuning);
		if (replacement)
			rule.push(`color:rgb(${replacement.color.join(' ')} / ${replacement.alpha})!important`);
		bind(node, 'resolved', rule.join(';'), fill ? background : undefined);
	}

	function check(node: HTMLElement, read: ColorReader) {
		// A sampled keyframe is not a static surface. An important correction
		// would freeze it even after Chrome advances the animation timeline.
		if (animations.has(node) || node.closest(excluded)) return;
		const style = getComputedStyle(node);
		if (style.display === 'none') return;
		const kind = get(node)?.kind;
		if (kind === 'exception' || kind === 'literal') return;
		const inherited = backing(node);
		if (isolated(style, inherited)) return protect(node, true);
		if (style.getPropertyValue(locked) === '1') return protect(node);
		if (style.backgroundImage !== 'none') return exceptional(node, style, inherited);
		if (kind === 'protected') return inspect(node);
		const fill = style.backgroundColor;
		const ink = kind === 'opacity' ? style.getPropertyValue(inkProperty) : style.color;
		// Relative rgb() computes to color(srgb …), unlike an equivalent literal rgb().
		const relative = fill.startsWith('color(srgb ') ? read(fill) : undefined;
		const known =
			plan.backgrounds.has(fill) ||
			(relative?.alpha === 1 && plan.backgrounds.has(rgb(relative.color)));
		// A protected image restores its author ink only at publication. A solid
		// card inside it must start a new inheritance chain in the same batch.
		if (inherited === 'unknown' && known) {
			const card = read(fill);
			if (
				card?.alpha === 1 &&
				(style.getPropertyValue(inkProperty) === ink ||
					style.getPropertyValue(authorInk) === ink)
			)
				return bind(node, 'resolved', `color:var(${inkProperty})!important`, card.color);
			if (!card) return release(node);
		}
		if (known && plan.inks.has(ink)) return release(node);
		const surface = read(fill);
		const base = typeof inherited === 'string' ? black : inherited;
		if (
			!known &&
			(!fill.startsWith('oklab(') || surface?.alpha !== 1 || !isDark(surface.color))
		) {
			const raw = plan.inks.has(fill) ? originalInk(node, style) : fill;
			return resolve(node, read, ink, base, raw);
		}
		const text = read(ink);
		if (!text) return release(node);
		let background = surface?.color;
		for (
			let parent = node.parentElement;
			!background && parent;
			parent = parent.parentElement
		) {
			const planned = get(parent)?.background;
			background =
				planned && typeof planned !== 'string'
					? planned
					: read(getComputedStyle(parent).backgroundColor)?.color;
		}
		background ??= base;
		const minimum = readableOpacity(text, background);
		if (minimum === undefined) return resolve(node, read, ink, background);
		if (minimum <= text.alpha) return release(node);
		if (kind !== 'opacity' && style.getPropertyValue(inkProperty) !== style.color)
			return resolve(node, read, ink, background);
		bind(
			node,
			'opacity',
			`color:oklab(from var(${inkProperty}) l a b / max(alpha, sign(alpha) * ${minimum}))!important`
		);
	}

	return {
		publish: output.publish,
		stop: output.stop,
		sample: output.sample,
		forget: output.forget,
		stageMotion: output.stageMotion,
		inspect,
		protect,
		check,
		image: (node: HTMLElement) => {
			exceptional(node, getComputedStyle(node), backing(node));
		},
		motion(node: HTMLElement, rule: string) {
			bind(node, 'exception', rule);
		},
	};
}
export type Corrections = ReturnType<typeof createCorrections>;
