import type { Tuning } from '../../../domain/palette';
import type { RenderingPolicy } from '../../../domain/rendering';
import { accentSelector, colorReader, inferAccent } from '../colors';
import { createCorrections } from '../corrections/inspect';
import type { createPatternReader } from '../pattern';
import type { CorrectionPlan } from '../styles/compiler';
import { watchAnimations } from './animations';
import { watchCoverage } from './coverage';
import type { formState } from './form-state';
import { watchLayers } from './layers';
import { observeMutations, visitTree, type Scope, type ScopeEvents } from './mutations';

function changesControls(record: MutationRecord) {
	for (const node of [...record.addedNodes, ...record.removedNodes]) {
		if (
			node instanceof Element &&
			(node.matches(accentSelector) || node.querySelector(accentSelector))
		)
			return true;
	}
	return false;
}

type CorrectionInputs = {
	plan: CorrectionPlan;
	tuning: Tuning;
	policy: RenderingPolicy;
	output: CSSStyleSheet;
	readPattern: ReturnType<typeof createPatternReader>['read'];
	watchForms: ReturnType<typeof formState>;
};

export function watchCorrections(
	scope: Scope,
	events: ScopeEvents,
	{ plan, tuning, policy, output, readPattern, watchForms }: CorrectionInputs
) {
	const doc = scope instanceof Document ? scope : scope.ownerDocument;
	const { guard, signal } = events;
	const animations = new Set<HTMLElement>();
	const corrections = createCorrections(scope, plan, tuning, readPattern, animations);
	signal.addEventListener('abort', corrections.stop);
	const layers = watchLayers(scope, events, corrections);
	const images = new Set<HTMLElement>();
	function inspect(node: HTMLElement) {
		events.discover(node);
		if (
			(node === doc.body && plan.pageImage) ||
			(node.hasAttribute('style') &&
				node.style.backgroundImage &&
				node.style.backgroundImage !== 'none')
		)
			images.add(node);
		else images.delete(node);
		layers.inspect(node);
	}
	function updateImages() {
		corrections.sample([...images], corrections.image);
		corrections.publish();
	}
	visitTree(scope, inspect);
	const updateMotion = watchAnimations(scope, events, corrections, {
		tuning,
		output,
		targets: animations,
		authorInk: plan.properties.authorInk,
		definitions: policy.selectors ? plan.animated : undefined,
	});
	const schedule = plan.verify
		? watchCoverage(scope, corrections, events, watchForms)
		: undefined;
	corrections.publish();
	const displayedAccent = () => inferAccent(doc, colorReader())?.join();
	const trackControls = !policy.shared && scope === doc;
	const accent = trackControls ? displayedAccent() : undefined;
	scope.addEventListener(
		'load',
		guard((event: Event) => {
			if (event.target instanceof HTMLImageElement && images.has(doc.body)) updateImages();
		}),
		{ capture: true, signal }
	);
	observeMutations(
		scope,
		events,
		(changes) => {
			const { nodes, targets, removed } = changes;
			if (trackControls && targets.some(changesControls) && displayedAccent() !== accent)
				return events.refresh();
			if (
				nodes.has(doc.body) &&
				(getComputedStyle(doc.body).backgroundImage !== 'none') !== plan.pageImage
			)
				return events.refresh();
			for (const root of removed) {
				corrections.forget(root);
				for (const image of images) if (root.contains(image)) images.delete(image);
			}
			layers.update(changes, () => corrections.sample([...nodes], inspect));
			updateMotion();
			if (schedule) schedule();
			else corrections.publish();
		},
		plan.verify
	);
	return updateImages;
}
