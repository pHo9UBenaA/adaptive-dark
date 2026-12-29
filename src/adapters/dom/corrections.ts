import { contrast, meetsContrast, recolor, type RGB, type Tuning } from '../../domain/palette';
import { blend, textOpacity } from '../../domain/theme';
import { colorReader, type ColorReader } from './colors';
import { auxiliarySheet } from './stylesheets';

const black: RGB = [0, 0, 0];
const sides = ['top', 'right', 'bottom', 'left'];

function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

function needsProtection(style: CSSStyleDeclaration) {
	return Boolean(
		(style.backgroundImage && style.backgroundImage !== 'none') ||
		(style.opacity && style.opacity !== '1') ||
		style.maskImage ||
		style.mixBlendMode ||
		style.getPropertyPriority('color') ||
		style.getPropertyPriority('background-color')
	);
}

// Read the declaration, not the displayed color: an earlier correction may still win.
function inlinePaint(node: HTMLElement, brightest: RGB, tuning: Tuning) {
	const { style } = node;
	if (style.background && !style.backgroundColor) return;
	const read = colorReader();
	const literal = (value: string) =>
		/currentcolor|var\(|light-dark\(/i.test(value) ? undefined : read(value);
	const declarations: string[] = [];
	let surface = brightest;
	if (style.backgroundColor && style.backgroundColor !== 'transparent') {
		const source = literal(style.backgroundColor);
		if (source?.alpha !== 1) return;
		const role =
			node === node.ownerDocument.body || node === node.ownerDocument.documentElement
				? 'page'
				: 'surface';
		surface = recolor(source.color, role, black, tuning);
		declarations.push(`background-color:${rgb(surface)}!important`);
	}
	if (style.color && style.color !== 'transparent') {
		const source = literal(style.color);
		if (source?.alpha !== 1) return;
		declarations.push(`color:${rgb(recolor(source.color, 'text', surface, tuning))}!important`);
	}
	for (const side of sides) {
		const property = `border-${side}-color`;
		const value = style.getPropertyValue(property);
		if (!value || value === 'currentcolor' || value === 'transparent') continue;
		const source = literal(value);
		if (source?.alpha !== 1) return;
		declarations.push(
			`${property}:${rgb(recolor(source.color, 'border', surface, tuning))}!important`
		);
	}
	return declarations.join(';');
}

type Kind = 'inline' | 'protected' | 'opacity' | 'resolved';
type Binding = { id: string; rule: string; kind: Kind; background: RGB | undefined };

export function createCorrections(
	doc: Document,
	attribute: string,
	brightest: RGB,
	tuning: Tuning
) {
	const sheet = auxiliarySheet();
	const bindings = new Map<HTMLElement, Binding>();
	const inkProperty = `--${attribute}-ink`;
	let serial = 0;
	let dirty = false;

	function release(node: HTMLElement) {
		if (!bindings.delete(node)) return;
		dirty = true;
		node.removeAttribute(attribute);
	}

	function bind(node: HTMLElement, kind: Kind, rule: string, background?: RGB) {
		if (!rule) return release(node);
		const old = bindings.get(node);
		if (rule === old?.rule && kind === old.kind) {
			old.background = background;
			return;
		}
		dirty = true;
		bindings.set(node, { rule, kind, background, id: old?.id ?? String(++serial) });
	}

	function protect(node: HTMLElement) {
		// Page canvases and compositing groups need a backing shared by multiple boxes.
		if (node === doc.body || node === doc.documentElement || node.childElementCount)
			return false;
		const pair: string[] = [];
		if (!node.style.color) pair.push(`color:var(--${attribute}-color,black)!important`);
		if (!node.style.backgroundColor)
			pair.push(`background-color:var(--${attribute}-background-color)!important`);
		bind(node, 'protected', pair.join(';'));
		return true;
	}

	function inspect(node: Element, styleChanged = false) {
		if (node.shadowRoot || node.matches('dialog,[role=dialog],[popover]')) return false;
		if (!(node instanceof HTMLElement)) return true;
		const kind = bindings.get(node)?.kind;
		if (kind === 'protected' && !styleChanged) return !node.childElementCount;
		if (!node.hasAttribute('style')) {
			if (kind === 'inline' || kind === 'protected') release(node);
			return true;
		}
		if (needsProtection(node.style)) return protect(node);
		const rule = inlinePaint(node, brightest, tuning);
		if (rule === undefined) return false;
		if (rule || kind === 'inline' || kind === 'protected') bind(node, 'inline', rule);
		return true;
	}

	function tree(root: Element) {
		if (!inspect(root)) return false;
		for (const node of root.querySelectorAll('*')) if (!inspect(node)) return false;
		return true;
	}

	function forget(root: Element) {
		for (const node of bindings.keys()) {
			if (!root.contains(node)) continue;
			release(node);
		}
	}

	// Only these corrections hide the author input. Read them together and restore
	// their markers before yielding; the selector and correction sheets stay active.
	function recheck(batch: HTMLElement[], uncovered: (node: HTMLElement) => boolean) {
		if (!bindings.size) return batch.some(uncovered);
		const suspended: HTMLElement[] = [];
		for (const node of batch) {
			if (bindings.get(node)?.kind !== 'resolved') continue;
			node.removeAttribute(attribute);
			suspended.push(node);
		}
		try {
			return batch.some(uncovered);
		} finally {
			for (const node of suspended) {
				const binding = bindings.get(node);
				if (binding) node.setAttribute(attribute, binding.id);
			}
		}
	}

	function resolve(
		node: HTMLElement,
		read: ColorReader,
		ink: string,
		backing: RGB,
		fill?: string
	) {
		const rule: string[] = [];
		let background = backing;
		if (fill) {
			const paint = read(fill);
			if (!paint) return false;
			const role = node === doc.body || node === doc.documentElement ? 'page' : 'surface';
			const surface = recolor(paint.color, role, backing, tuning);
			background = blend(surface, backing, paint.alpha);
			rule.push(`background-color:rgb(${surface.join(' ')} / ${paint.alpha})!important`);
		}
		const text = read(ink);
		if (
			text &&
			!meetsContrast(contrast(blend(text.color, background, text.alpha), background), 'text')
		) {
			const color = recolor(text.color, 'text', background, tuning);
			const alpha = textOpacity(color, background, text.alpha);
			rule.push(`color:rgb(${color.join(' ')} / ${alpha})!important`);
		}
		bind(node, 'resolved', rule.join(';'), fill ? background : undefined);
		return true;
	}

	function detach() {
		doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((item) => item !== sheet);
	}

	function publish() {
		if (!dirty) return;
		dirty = false;
		if (!bindings.size) return detach();
		const css: string[] = [];
		for (const [node, { id, rule }] of bindings) {
			if (node.getAttribute(attribute) !== id) node.setAttribute(attribute, id);
			css.push(`[${attribute}="${id}"]{${rule}}`);
		}
		sheet.replaceSync(css.join(''));
		if (!doc.adoptedStyleSheets.includes(sheet)) doc.adoptedStyleSheets.push(sheet);
	}

	return {
		tree,
		inspect,
		forget,
		publish,
		protect,
		recheck,
		resolve,
		background: (node: Element) =>
			node instanceof HTMLElement ? bindings.get(node)?.background : undefined,
		covered(node: HTMLElement) {
			const kind = bindings.get(node)?.kind;
			if (kind === 'protected') return inspect(node, true);
			return kind === 'inline';
		},
		ink(node: HTMLElement, style: CSSStyleDeclaration) {
			return bindings.get(node)?.kind === 'opacity'
				? style.getPropertyValue(inkProperty)
				: style.color;
		},
		releaseInk: release,
		raiseOpacity(node: HTMLElement, style: CSSStyleDeclaration, minimum: number) {
			if (
				bindings.get(node)?.kind !== 'opacity' &&
				style.getPropertyValue(inkProperty) !== style.color
			)
				return false;
			// Keep later variable changes live, including a deliberately transparent label.
			bind(
				node,
				'opacity',
				`color:oklab(from var(${inkProperty}) l a b / max(alpha, sign(alpha) * ${minimum}))!important`
			);
			return true;
		},
		stop() {
			detach();
			for (const node of bindings.keys()) node.removeAttribute(attribute);
			bindings.clear();
		},
	};
}

export type Corrections = ReturnType<typeof createCorrections>;
