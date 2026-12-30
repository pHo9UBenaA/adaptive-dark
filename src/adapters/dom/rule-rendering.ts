import type { Tuning } from '../../domain/palette';
import type { RenderingPolicy } from '../../domain/rendering';
import { colorReader, inferAccent } from './colors';
import { createCorrections } from './corrections';
import { formState } from './form-state';
import { motionPlan } from './motion';
import { layers } from './overlap';
import { createPatternReader } from './pattern';
import { rollbackOnError } from './rollback';
import { watchCoverage } from './rule-coverage';
import { compileRules, type CorrectionPlan } from './rule-palette';
import { auxiliarySheet } from './stylesheets';

type Scope = Document | ShadowRoot;

function changesControls(record: MutationRecord) {
	const controls = 'a[href],button,[role="button"]';
	for (const node of [...record.addedNodes, ...record.removedNodes]) {
		if (node instanceof Element && (node.matches(controls) || node.querySelector(controls)))
			return true;
	}
	return false;
}

export function renderRules(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Tuning,
	refresh: () => void,
	attribute: string,
	patterns = createPatternReader(doc),
	restore: () => void,
	policy: RenderingPolicy
) {
	const active = new Map<Scope, { stop: () => void; images?: () => void }>();
	const watchForms = formState(doc);
	function stop() {
		for (const subscription of active.values()) subscription.stop();
		active.clear();
	}
	const guarded = rollbackOnError(restore);
	function discover(node: Element) {
		if (node.shadowRoot && !active.has(node.shadowRoot))
			attach(node.shadowRoot, auxiliarySheet());
	}
	function pruneScopes() {
		for (const [root, subscription] of active)
			if (root instanceof ShadowRoot && !root.host.isConnected) {
				subscription.stop();
				active.delete(root);
			}
	}
	let serial = 0;
	function attach(scope: Scope, sheet: CSSStyleSheet) {
		// A moved node can be bound in its new root before the old observer releases it.
		const marker = scope === doc ? attribute : `${attribute}-${++serial}`;
		const plan = compileRules(doc, sheet, tuning, marker, scope, policy);
		function detach() {
			scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((item) => item !== sheet);
		}
		sheet.replaceSync(plan.css);
		scope.adoptedStyleSheets.push(sheet);
		active.set(scope, { stop: detach });
		if (plan.corrections) return correct(scope, plan.corrections, detach);
		if (!policy.selectors) return;

		// Selector changes are native. Only new scopes and stylesheet edits need JS.
		function scan(root: Scope | Element) {
			if (root instanceof Element) discover(root);
			for (const node of root.querySelectorAll('*')) discover(node);
		}
		scan(scope);
		const observer = new MutationObserver(
			guarded((records: MutationRecord[]) => {
				for (const record of records) {
					if (record.target instanceof HTMLStyleElement) return refresh();
					for (const node of [...record.addedNodes, ...record.removedNodes]) {
						if (!(node instanceof Element)) continue;
						if (node.matches('style,link')) return refresh();
						if (node.getRootNode() === scope) scan(node);
						else pruneScopes();
					}
				}
			})
		);
		observer.observe(scope, { childList: true, subtree: true });
		active.set(scope, {
			stop() {
				observer.disconnect();
				detach();
			},
		});
	}
	function correct(scope: Scope, plan: CorrectionPlan, detach: () => void) {
		const animations = new Set<HTMLElement>();
		const corrections = createCorrections(scope, plan, tuning, patterns.read, animations);
		const controller = new AbortController();
		const options = { capture: true, signal: controller.signal };
		let coverage: ReturnType<typeof watchCoverage> | undefined;
		let sizes: ResizeObserver | undefined;
		const pairs = new WeakMap<Element, Element>();
		const members = new Map<Element, Element[]>();
		const images = new Set<HTMLElement>();
		let remaining = 32;
		function overlap(group: Element) {
			const pair = group.getRootNode() === scope ? layers(group, remaining > 0) : undefined;
			const next = pair ? [pair.backing, pair.label] : [];
			for (const node of members.get(group) ?? []) {
				if (next.includes(node)) continue;
				pairs.delete(node);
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
			sizes ??= new ResizeObserver(
				guarded((entries: ResizeObserverEntry[]) => {
					remaining = 32;
					const changed = new Set(entries.map((entry) => pairs.get(entry.target)));
					for (const owner of changed) if (owner) overlap(owner);
					corrections.publish();
				})
			);
			for (const node of next) {
				if (!pairs.has(node)) sizes.observe(node);
				pairs.set(node, group);
				if (node instanceof HTMLElement) {
					if (pair.covered) corrections.sample([node], corrections.inspect);
					else corrections.protect(node);
				}
			}
		}
		function inspect(node: HTMLElement) {
			discover(node);
			if (
				(node === doc.body && plan.pageImage) ||
				(node.hasAttribute('style') &&
					node.style.backgroundImage &&
					node.style.backgroundImage !== 'none')
			)
				images.add(node);
			else images.delete(node);
			if (!pairs.has(node)) corrections.inspect(node);
			if (node.childElementCount === 2 || members.has(node)) overlap(node);
		}
		function tree(root: Element | ShadowRoot, visit = inspect) {
			if (root instanceof HTMLElement) visit(root);
			for (const node of root.querySelectorAll('*'))
				if (node instanceof HTMLElement) visit(node);
		}
		function updateMotion() {
			const motion = motionPlan(
				doc,
				output,
				tuning,
				scope.getAnimations(),
				scope === doc && policy.selectors
			);
			for (const node of animations)
				if (node.getRootNode() === scope) corrections.inspect(node);
			animations.clear();
			for (const [node, boxes] of motion.targets) {
				if (!(node instanceof HTMLElement) || node.getRootNode() !== scope) continue;
				animations.add(node);
				let rule = '';
				for (const [pseudo, paint] of boxes) {
					if (paint !== 'surface') continue;
					const ink = `color:var(${plan.properties.authorInk},black)!important`;
					rule += pseudo ? `&${pseudo}{${ink}}` : `${ink};`;
				}
				corrections.motion(node, rule);
			}
			return motion.css;
		}
		function updateImages() {
			corrections.sample([...images], (node) => corrections.image(node));
			corrections.publish();
		}
		const displayedAccent = () =>
			!policy.shared ? inferAccent(doc, colorReader())?.join() : undefined;
		function mutations(records: MutationRecord[]) {
			const inputs = records.filter((record) => !record.attributeName?.startsWith(attribute));
			if (!inputs.length) return;
			const changed = new Set<HTMLElement>();
			const groups = new Set<Element>();
			remaining = 32;
			for (const record of inputs) {
				if (record.target instanceof HTMLStyleElement) return refresh();
				if (record.target instanceof HTMLElement && record.target.getRootNode() === scope) {
					if (
						record.attributeName === 'style' ||
						record.attributeName === 'role' ||
						record.attributeName === 'popover'
					)
						changed.add(record.target);
					const group = pairs.get(record.target);
					if (group) groups.add(group);
					if (record.type === 'childList') groups.add(record.target);
				}
				for (const node of [...record.addedNodes, ...record.removedNodes]) {
					if (!(node instanceof Element)) continue;
					if (node.matches('style,link')) return refresh();
					if (node.getRootNode() === scope) tree(node, (child) => changed.add(child));
					else {
						corrections.forget(node);
						for (const group of members.keys())
							if (node.contains(group)) groups.add(group);
						for (const image of images) if (node.contains(image)) images.delete(image);
						pruneScopes();
					}
				}
			}
			if (!policy.shared && inputs.some(changesControls) && displayedAccent() !== accent)
				return refresh();
			if (
				changed.has(doc.body) &&
				(getComputedStyle(doc.body).backgroundImage !== 'none') !== plan.pageImage
			)
				return refresh();
			corrections.sample([...changed], inspect);
			for (const group of groups) overlap(group);
			// A new consumer announces itself with animationstart. Only active
			// consumers can lose a shared mapping during a DOM edit.
			if (animations.size) corrections.stageMotion(updateMotion());
			if (coverage) coverage.schedule();
			else corrections.publish();
		}
		const observer = new MutationObserver(guarded(mutations));
		active.set(scope, {
			images: updateImages,
			stop() {
				observer.disconnect();
				controller.abort();
				coverage?.stop();
				sizes?.disconnect();
				corrections.stop();
				detach();
			},
		});
		tree(scope instanceof Document ? scope.documentElement : scope);
		const keyframes = updateMotion();
		if (plan.verify) coverage = watchCoverage(scope, corrections, restore, watchForms);
		corrections.publish(keyframes);
		const accent = displayedAccent();
		for (const type of ['animationstart', 'animationend', 'animationcancel'])
			scope.addEventListener(
				type,
				guarded((event: Event) => {
					if (event instanceof AnimationEvent && plan.animated.has(event.animationName))
						corrections.publish(updateMotion());
				}),
				options
			);
		scope.addEventListener(
			'load',
			guarded((event: Event) => {
				if (event.target instanceof HTMLImageElement && images.has(doc.body))
					updateImages();
			}),
			options
		);
		observer.observe(scope, {
			childList: true,
			subtree: true,
			attributes: true,
			...(coverage ? {} : { attributeFilter: ['style', 'role', 'popover'] }),
		});
	}
	try {
		attach(doc, output);
	} catch (error) {
		stop();
		throw error;
	}
	patterns.onReady(
		guarded(() => {
			for (const subscription of active.values()) subscription.images?.();
		})
	);
	return {
		stop,
		scopes: () => active.keys(),
	};
}
