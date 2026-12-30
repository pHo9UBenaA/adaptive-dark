import { auxiliarySheet } from '../stylesheets';
import type { Backdrop } from './paint';

type Kind = 'literal' | 'protected' | 'opacity' | 'resolved' | 'exception';
type Binding = { rule: string; kind: Kind; background?: Backdrop | undefined };

export function plainInline(node: HTMLElement) {
	const style = node.style;
	return (
		!node.matches('dialog,[role=dialog],[popover]') &&
		(!style.backgroundImage || style.backgroundImage === 'none') &&
		(!style.opacity || style.opacity === '1') &&
		!style.maskImage &&
		!style.mixBlendMode &&
		!style.getPropertyPriority('color') &&
		!style.getPropertyPriority('background-color') &&
		!/var\(|currentcolor|light-dark\(/i.test(style.cssText)
	);
}

// Bindings describe the next batch. Only publish() changes the stylesheet.
export function correctionSheet(scope: Document | ShadowRoot, attribute: string) {
	const sheet = auxiliarySheet();
	const bindings = new Map<HTMLElement, Binding>();
	let tokens = new Map<string, string>();
	let serial = 0;
	let motion = '';
	let pendingMotion = '';
	let dirty = false;

	function release(node: HTMLElement) {
		if (!bindings.delete(node)) return;
		dirty = true;
		node.removeAttribute(attribute);
	}

	function bind(node: HTMLElement, kind: Kind, rule: string, background?: Backdrop) {
		if (!rule) return release(node);
		dirty ||= bindings.get(node)?.rule !== rule;
		bindings.set(node, { rule, kind, background });
	}

	function detach() {
		if (scope.adoptedStyleSheets.includes(sheet))
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((item) => item !== sheet);
	}

	function publish(keyframes = pendingMotion) {
		pendingMotion = keyframes;
		if (!dirty && motion === keyframes) return;
		dirty = false;
		const next = new Map<string, string>();
		const available = new Set(tokens.values());
		for (const { rule } of bindings.values()) {
			const previous = tokens.get(rule);
			if (previous) available.delete(previous);
		}
		for (const [node, { rule }] of bindings) {
			const previous = node.getAttribute(attribute);
			const id =
				next.get(rule) ??
				tokens.get(rule) ??
				(previous && available.delete(previous) ? previous : String(++serial));
			next.set(rule, id);
			if (previous !== id) node.setAttribute(attribute, id);
		}
		if (
			keyframes === motion &&
			next.size === tokens.size &&
			[...next.keys()].every((rule) => tokens.has(rule))
		)
			return;
		tokens = next;
		motion = keyframes;
		if (!tokens.size && !motion) return detach();
		const css = [motion];
		for (const [rule, id] of tokens) css.push(`[${attribute}="${id}"]{${rule}}`);
		sheet.replaceSync(css.join(''));
		if (!scope.adoptedStyleSheets.includes(sheet)) scope.adoptedStyleSheets.push(sheet);
	}

	// Restore markers in the same task, even if a computed-style read throws.
	function sample(
		batch: readonly HTMLElement[],
		inspect: (node: HTMLElement) => void,
		onlyResolved = false
	) {
		const suspended = new Map<HTMLElement, string>();
		try {
			for (const node of batch) {
				const binding = bindings.get(node);
				if (!binding || (onlyResolved && binding.kind !== 'resolved')) continue;
				if (binding.kind === 'literal' && plainInline(node)) continue;
				const id = node.getAttribute(attribute);
				if (!id) continue;
				suspended.set(node, id);
				node.removeAttribute(attribute);
			}
			for (const node of batch) inspect(node);
		} finally {
			for (const [node, id] of suspended)
				if (bindings.has(node)) node.setAttribute(attribute, id);
		}
	}

	return {
		bind,
		release,
		publish,
		stageMotion: (css: string) => {
			pendingMotion = css;
		},
		sample,
		get: (node: Element) => (node instanceof HTMLElement ? bindings.get(node) : undefined),
		forget: (root: Element) => {
			for (const node of bindings.keys()) if (root.contains(node)) release(node);
		},
		stop: () => {
			detach();
			for (const node of bindings.keys()) node.removeAttribute(attribute);
			bindings.clear();
		},
	};
}
