import { recolor, type RGB, type Tuning } from '../../domain/palette';
import { colorReader } from './colors';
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

export function createCorrections(
	doc: Document,
	attribute: string,
	brightest: RGB,
	tuning: Tuning
) {
	const sheet = auxiliarySheet();
	const bindings = new Map<Element, { id: string; rule: string }>();
	const protectedLabels = new WeakSet<Element>();
	const adjustedInk = new WeakSet<Element>();
	const inkProperty = `--${attribute}-ink`;
	let serial = 0;
	let dirty = false;

	function bind(node: Element, rule: string) {
		const old = bindings.get(node);
		if (rule === (old?.rule ?? '')) return;
		dirty = true;
		if (rule) bindings.set(node, { rule, id: old?.id ?? String(++serial) });
		else {
			bindings.delete(node);
			node.removeAttribute(attribute);
		}
	}

	function protect(node: HTMLElement) {
		// Page canvases and compositing groups need a backing shared by multiple boxes.
		if (node === doc.body || node === doc.documentElement || node.childElementCount)
			return false;
		const pair: string[] = [];
		if (!node.style.color) pair.push(`color:var(--${attribute}-color,black)!important`);
		if (!node.style.backgroundColor)
			pair.push(`background-color:var(--${attribute}-background-color)!important`);
		adjustedInk.delete(node);
		protectedLabels.add(node);
		bind(node, pair.join(';'));
		return true;
	}

	function inspect(node: Element) {
		if (node.shadowRoot || node.matches('dialog,[role=dialog],[popover]')) return false;
		if (!(node instanceof HTMLElement)) return true;
		if (!node.hasAttribute('style')) {
			if (!protectedLabels.has(node) && !adjustedInk.has(node)) bind(node, '');
			return true;
		}
		if (needsProtection(node.style) || protectedLabels.has(node)) return protect(node);
		const rule = inlinePaint(node, brightest, tuning);
		if (rule === undefined) return false;
		if (rule) adjustedInk.delete(node);
		if (!adjustedInk.has(node)) bind(node, rule);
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
			protectedLabels.delete(node);
			adjustedInk.delete(node);
			bind(node, '');
		}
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
		inlineChanged(node: Element) {
			protectedLabels.delete(node);
			return inspect(node);
		},
		covered(node: Element) {
			if (protectedLabels.delete(node)) return inspect(node);
			return bindings.has(node) && !adjustedInk.has(node);
		},
		ink(node: Element, style: CSSStyleDeclaration) {
			return adjustedInk.has(node) ? style.getPropertyValue(inkProperty) : style.color;
		},
		releaseInk(node: Element) {
			if (adjustedInk.delete(node)) bind(node, '');
		},
		raiseOpacity(node: Element, style: CSSStyleDeclaration, minimum: number) {
			if (!adjustedInk.has(node) && style.getPropertyValue(inkProperty) !== style.color)
				return false;
			// Keep later variable changes live, including a deliberately transparent label.
			adjustedInk.add(node);
			bind(
				node,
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
