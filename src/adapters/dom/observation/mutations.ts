import type { Guard } from '../rollback';

export type Scope = Document | ShadowRoot;
export type ScopeEvents = {
	guard: Guard;
	signal: AbortSignal;
	refresh: () => void;
	discover: (node: HTMLElement) => void;
	pruneScopes: () => void;
	markerPrefix: string;
};

export function visitTree(root: Scope | Element, visit: (node: HTMLElement) => void) {
	if (root instanceof HTMLElement) visit(root);
	for (const node of root.querySelectorAll('*')) if (node instanceof HTMLElement) visit(node);
}

export type Changes = {
	nodes: Set<HTMLElement>;
	removed: Element[];
	targets: MutationRecord[];
};
const paintAttributes = ['style', 'role', 'popover'];

export function observeMutations(
	scope: Scope,
	events: ScopeEvents,
	update?: (changes: Changes) => void,
	verify = false
) {
	const observer = new MutationObserver(
		events.guard((records: MutationRecord[]) => {
			const targets = records.filter(
				(record) => !record.attributeName?.startsWith(events.markerPrefix)
			);
			if (!targets.length) return;
			const nodes = new Set<HTMLElement>();
			const removed: Element[] = [];
			const visit = update ? (node: HTMLElement) => nodes.add(node) : events.discover;
			for (const record of targets) {
				const { target, attributeName } = record;
				if (target instanceof HTMLStyleElement) return events.refresh();
				if (
					attributeName &&
					paintAttributes.includes(attributeName) &&
					target instanceof HTMLElement &&
					target.getRootNode() === scope
				)
					nodes.add(target);
				for (const node of [...record.addedNodes, ...record.removedNodes]) {
					if (!(node instanceof Element)) continue;
					if (node.matches('style,link')) return events.refresh();
					if (node.getRootNode() === scope) visitTree(node, visit);
					else removed.push(node);
				}
			}
			if (removed.length) events.pruneScopes();
			update?.({ nodes, removed, targets });
		})
	);
	events.signal.addEventListener('abort', () => observer.disconnect());
	observer.observe(scope, {
		childList: true,
		subtree: true,
		attributes: Boolean(update),
		...(update && !verify ? { attributeFilter: paintAttributes } : {}),
	});
}
