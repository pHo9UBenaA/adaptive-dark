import type { Corrections } from '../corrections/inspect';
import { layers } from '../overlap';
import type { Changes, Scope, ScopeEvents } from './mutations';

const measurementBudget = 32;

export function watchLayers(
	scope: Scope,
	{ guard, signal }: Pick<ScopeEvents, 'guard' | 'signal'>,
	corrections: Pick<Corrections, 'inspect' | 'protect' | 'sample' | 'publish'>
) {
	let sizes: ResizeObserver | undefined;
	const owners = new WeakMap<Element, Element>();
	const members = new Map<Element, Element[]>();
	let remaining = measurementBudget;
	signal.addEventListener('abort', () => sizes?.disconnect());

	function resize(entries: ResizeObserverEntry[]) {
		remaining = measurementBudget;
		const changed = new Set(entries.map((entry) => owners.get(entry.target)));
		for (const owner of changed) if (owner) overlap(owner);
		corrections.publish();
	}

	function overlap(group: Element) {
		const pair = group.getRootNode() === scope ? layers(group, remaining > 0) : undefined;
		const next = pair ? [pair.backing, pair.label] : [];
		for (const node of members.get(group) ?? []) {
			if (next.includes(node) || owners.get(node) !== group) continue;
			owners.delete(node);
			sizes?.unobserve(node);
			if (node instanceof HTMLElement && node.getRootNode() === scope)
				corrections.inspect(node);
		}
		if (!pair) {
			members.delete(group);
			return;
		}
		members.set(group, next);
		remaining--;
		sizes ??= new ResizeObserver(guard(resize));
		for (const node of next) {
			if (!owners.has(node)) sizes.observe(node);
			owners.set(node, group);
			if (!(node instanceof HTMLElement)) continue;
			if (pair.covered) corrections.sample([node], corrections.inspect);
			else corrections.protect(node);
		}
	}

	return {
		inspect(node: HTMLElement) {
			if (!owners.has(node)) corrections.inspect(node);
			if (node.childElementCount === 2 || members.has(node)) overlap(node);
		},
		update({ targets, removed }: Changes, inspectChanges: () => void) {
			remaining = measurementBudget;
			const groups = new Set<Element>();
			for (const { target, type } of targets) {
				if (!(target instanceof HTMLElement)) continue;
				const owner = owners.get(target);
				if (owner) groups.add(owner);
				if (type === 'childList') groups.add(target);
			}
			for (const root of removed)
				for (const group of members.keys()) if (root.contains(group)) groups.add(group);
			inspectChanges();
			for (const group of groups) overlap(group);
		},
	};
}
