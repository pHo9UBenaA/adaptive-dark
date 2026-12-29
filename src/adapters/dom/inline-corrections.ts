import { recolor, type RGB, type Tuning } from '../../domain/palette';
import { colorReader } from './colors';
import { auxiliarySheet } from './stylesheets';

const black: RGB = [0, 0, 0];
const sides = ['top', 'right', 'bottom', 'left'];

function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

// Read the declaration, not the displayed color: an earlier correction may still win.
function inlinePaint(node: HTMLElement, brightest: RGB, tuning: Tuning) {
	const { style } = node;
	if (
		(style.backgroundImage && style.backgroundImage !== 'none') ||
		(style.opacity && style.opacity !== '1') ||
		style.maskImage ||
		style.mixBlendMode ||
		(style.background && !style.backgroundColor) ||
		style.getPropertyPriority('color') ||
		style.getPropertyPriority('background-color')
	)
		return;
	const read = colorReader();
	const literal = (value: string) =>
		/currentcolor|var\(|light-dark\(/i.test(value) ? undefined : read(value);
	const declarations: string[] = [];
	let surface = brightest;
	let fill = '';
	if (style.backgroundColor && style.backgroundColor !== 'transparent') {
		const source = literal(style.backgroundColor);
		if (source?.alpha !== 1) return;
		const role =
			node === node.ownerDocument.body || node === node.ownerDocument.documentElement
				? 'page'
				: 'surface';
		surface = recolor(source.color, role, black, tuning);
		fill = rgb(surface);
		declarations.push(`background-color:${fill}!important`);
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
	return { rule: declarations.join(';'), fill };
}

export function inlineCorrections(
	doc: Document,
	attribute: string,
	brightest: RGB,
	tuning: Tuning
) {
	const sheet = auxiliarySheet();
	const bindings = new Map<Element, { id: string; rule: string; fill: string }>();
	let serial = 0;
	let dirty = false;

	function inspect(node: Element) {
		if (node.shadowRoot || node.matches('dialog,[role=dialog],[popover]')) return false;
		if (!(node instanceof HTMLElement)) return true;
		const old = bindings.get(node);
		if (!old && !node.hasAttribute('style')) return true;
		const paint = inlinePaint(node, brightest, tuning);
		if (!paint) return false;
		if (paint.rule === (old?.rule ?? '')) return true;
		dirty = true;
		if (paint.rule) bindings.set(node, { ...paint, id: old?.id ?? String(++serial) });
		else {
			bindings.delete(node);
			node.removeAttribute(attribute);
		}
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
			bindings.delete(node);
			node.removeAttribute(attribute);
			dirty = true;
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
		covers: (node: Element, fill: string) => bindings.get(node)?.fill === fill,
		stop() {
			detach();
			for (const node of bindings.keys()) node.removeAttribute(attribute);
			bindings.clear();
		},
	};
}
