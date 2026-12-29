import type { Tuning } from '../../domain/palette';
import { colorReader, inferAccent } from './colors';
import { inlineCorrections } from './inline-corrections';
import { watchCoverage } from './rule-coverage';
import { compileRules } from './rule-palette';

function changesControls(record: MutationRecord) {
	const controls = 'a[href],button,[role="button"]';
	for (const node of [...record.addedNodes, ...record.removedNodes]) {
		if (node instanceof Element && (node.matches(controls) || node.querySelector(controls)))
			return true;
	}
	return false;
}

function changedInputs(
	records: MutationRecord[],
	corrections: ReturnType<typeof inlineCorrections>
) {
	for (const record of records) {
		if (record.target instanceof HTMLStyleElement) return true;
		if (
			record.type === 'attributes' &&
			record.target instanceof Element &&
			!corrections.inspect(record.target)
		)
			return true;
		for (const node of record.removedNodes) {
			if (!(node instanceof Element)) continue;
			if (node.matches('style,link')) return true;
			if (!node.isConnected) corrections.forget(node);
		}
		for (const node of record.addedNodes) {
			if (
				node instanceof Element &&
				node.isConnected &&
				(node.matches('style,link') || !corrections.tree(node))
			)
				return true;
		}
	}
	return false;
}

export function renderRules(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Tuning,
	refresh: () => void,
	attribute: string
) {
	const plan = compileRules(doc, output, tuning);
	if (!plan) return;
	const { animated } = plan;
	if (
		animated.size &&
		doc
			.getAnimations()
			.some(
				(animation) =>
					animation instanceof CSSAnimation && animated.has(animation.animationName)
			)
	)
		return;
	const corrections = inlineCorrections(doc, attribute, plan.brightest, tuning);
	if (!corrections.tree(doc.documentElement)) return;
	output.replaceSync(plan.css);
	doc.adoptedStyleSheets.push(output);
	let coverage: ReturnType<typeof watchCoverage>;
	try {
		corrections.publish();
		if (plan.verify) {
			coverage = watchCoverage(doc, plan.backgrounds, plan.inks, corrections.covers, refresh);
			if (!coverage) {
				corrections.stop();
				doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((sheet) => sheet !== output);
				return;
			}
		}
	} catch (error) {
		corrections.stop();
		throw error;
	}
	function started(event: AnimationEvent) {
		if (animated.has(event.animationName)) refresh();
	}
	if (animated.size) doc.addEventListener('animationstart', started, true);
	// Compare displayed accents only to detect a change. Recompile from author colors.
	const displayedAccent = () => inferAccent(doc, colorReader())?.join();
	const initialAccent = displayedAccent();
	const observer = new MutationObserver((records) => {
		const inputs = records.filter((record) => record.attributeName !== attribute);
		if (!inputs.length) return;
		if (changedInputs(inputs, corrections)) return refresh();
		if (inputs.some(changesControls) && displayedAccent() !== initialAccent) return refresh();
		corrections.publish();
		coverage?.schedule();
	});
	observer.observe(doc, {
		childList: true,
		subtree: true,
		attributes: true,
		...(coverage ? {} : { attributeFilter: ['style', 'role', 'popover'] }),
	});
	return {
		poll: coverage?.poll,
		stop() {
			doc.removeEventListener('animationstart', started, true);
			observer.disconnect();
			coverage?.stop();
			corrections.stop();
		},
	};
}
