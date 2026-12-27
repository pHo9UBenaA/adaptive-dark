import { recolor, type RGB, type Tuning } from '../../domain/palette';
import { blend, textOpacity } from '../../domain/theme';
import { colorReader } from './colors';
import { lightGradient } from './gradient';
import type { AnimatedPaint, Motion } from './motion';

export type Backdrop = RGB | 'unknown' | 'isolated';
export type Paint = { background: Backdrop; rule: string };

const white: RGB = [255, 255, 255];
export const black: RGB = [0, 0, 0];

type DecorationCheck = (
	element: Element,
	style: CSSStyleDeclaration
) => 'tile' | 'edge' | undefined;

function boundary(
	element: Element | null,
	style: CSSStyleDeclaration,
	inherited: Backdrop,
	decoration?: DecorationCheck
) {
	if (
		inherited === 'isolated' ||
		style.opacity !== '1' ||
		style.mixBlendMode !== 'normal' ||
		style.maskImage !== 'none'
	)
		return 'isolated';
	if (!element) return style.backgroundImage === 'none' ? undefined : 'image';
	if (
		element.hasAttribute('style') &&
		element instanceof HTMLElement &&
		(element.style.getPropertyPriority('background-color') ||
			element.style.getPropertyPriority('color'))
	)
		return 'unknown';
	if (style.backgroundImage !== 'none') {
		const kind = decoration?.(element, style);
		return kind === 'edge' ? undefined : (kind ?? 'image');
	}
	// Painting a transparent root stops the body image from covering the viewport.
	const doc = element.ownerDocument;
	if (
		element === doc.documentElement &&
		style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
		getComputedStyle(doc.body).backgroundImage !== 'none'
	)
		return 'unknown';
	return undefined;
}

export function createPainter(
	tuning: Tuning,
	accent: RGB | undefined,
	decoration?: DecorationCheck,
	targets?: ReadonlyMap<Element, ReadonlyMap<string, string>>,
	motion?: Motion
) {
	const read = colorReader();
	// A one-entry cache covers adjacent list rows without retaining pages of unique colors.
	let previous: { parent: Backdrop; fill: string; ink: string; paint: Paint } | undefined;

	function resolve(
		element: Element | null,
		style: CSSStyleDeclaration,
		inherited: Backdrop,
		protect: boolean,
		animated?: AnimatedPaint
	): Paint {
		const root = element !== null && element === element.ownerDocument.documentElement;
		const page = root || (element !== null && element === element.ownerDocument.body);
		const end = element ? targets?.get(element) : undefined;
		const fill = end?.get('background-color') ?? style.backgroundColor;
		const ink = end?.get('color') ?? style.color;
		if (animated === 'ink') return { background: 'unknown', rule: '' };
		if (animated === 'surface')
			return { background: 'unknown', rule: `color:${ink}!important` };
		const treatment = protect ? 'unknown' : boundary(element, style, inherited, decoration);
		const gradient =
			treatment === 'image' ? lightGradient(style, page, tuning, read) : undefined;
		const tile = treatment === 'tile';
		const source = tile
			? { color: white, alpha: 1 }
			: (read(fill) ?? (root ? { color: white, alpha: 1 } : undefined));
		const blocked =
			treatment === 'image' ? 'unknown' : treatment === 'tile' ? undefined : treatment;
		if (
			!animated &&
			!gradient &&
			(blocked || (inherited === 'unknown' && source?.alpha !== 1))
		) {
			// A changed ancestor must not lighten inherited text over an untouched image.
			const rule = typeof inherited === 'string' ? '' : `color:${ink}!important`;
			return { background: blocked ?? inherited, rule };
		}
		const elevated = element?.matches('dialog,[role=dialog],[popover]');
		const bordered = style.borderStyle !== 'none';
		const ordinary = !page && !bordered && !elevated && !gradient && !animated;
		if (
			ordinary &&
			previous?.parent === inherited &&
			previous.fill === fill &&
			previous.ink === ink
		)
			return previous.paint;

		const base = typeof inherited === 'string' ? black : inherited;
		const declarations: string[] = [];
		const set = (property: string, color: RGB, alpha = 1) =>
			declarations.push(`${property}:rgb(${color.join(' ')} / ${alpha})!important`);
		let background = base;
		if (animated) background = animated;
		else if (gradient) {
			declarations.push(`background-image:${gradient.image}!important`);
			background = gradient.upper;
		} else if (source) {
			const { color, alpha } = source;
			let surface = recolor(color, page ? 'page' : 'surface', base, tuning);
			if (elevated) surface = blend(white, surface, 0.06);
			if (accent && !(page && tuning.oled) && Math.max(...color) - Math.min(...color) < 12)
				surface = blend(accent, surface, (0.03 * tuning.saturation) / 100);
			set('background-color', surface, alpha);
			background = alpha === 1 ? surface : blend(surface, base, alpha);
		}
		const foreground = read(ink);
		if (foreground) {
			const text = recolor(foreground.color, 'text', background, tuning);
			set('color', text, textOpacity(text, background, foreground.alpha));
		}
		if (bordered) {
			for (const side of ['top', 'right', 'bottom', 'left']) {
				const border = `border-${side}`;
				if (style.getPropertyValue(`${border}-style`) === 'none') continue;
				const paint = read(
					end?.get(`${border}-color`) ?? style.getPropertyValue(`${border}-color`)
				);
				if (paint)
					set(
						`${border}-color`,
						recolor(paint.color, 'border', background, tuning),
						paint.alpha
					);
			}
		}
		if (tile) declarations.push('background-blend-mode:multiply!important');
		if (root) declarations.push('color-scheme:dark');
		const result = { background, rule: declarations.join(';') };
		if (ordinary) previous = { parent: inherited, fill, ink, paint: result };
		return result;
	}

	return function paint(
		element: Element,
		inherited: Backdrop,
		protect = false,
		generated = false
	): Paint {
		const boxes = motion?.get(element);
		const host = resolve(
			element,
			getComputedStyle(element),
			inherited,
			protect,
			boxes?.get('')
		);
		if (!generated) return host;
		let rule = host.rule;
		for (const pseudo of ['::before', '::after']) {
			const style = getComputedStyle(element, pseudo);
			if (style.content === 'none' || style.content === 'normal') continue;
			const content = resolve(null, style, host.background, false, boxes?.get(pseudo));
			if (content.rule) rule += `;&${pseudo}{${content.rule}}`;
		}
		return { background: host.background, rule };
	};
}
