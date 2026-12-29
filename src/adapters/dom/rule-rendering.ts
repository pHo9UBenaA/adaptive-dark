import type { Tuning } from '../../domain/palette';
import { watchCoverage } from './rule-coverage';
import { compileRules, needsBackdrop } from './rule-palette';

function needsResolution(node: Element) {
	if (node.shadowRoot || node.matches('dialog,[role=dialog],[popover]')) return true;
	if (!(node instanceof HTMLElement) || !node.hasAttribute('style')) return false;
	const { style } = node;
	return Boolean(
		style.color || style.background || style.backgroundColor || needsBackdrop(style)
	);
}

function checkTree(root: Element) {
	if (needsResolution(root)) return true;
	for (const child of root.querySelectorAll('*')) if (needsResolution(child)) return true;
	return false;
}

function changedInputs(records: MutationRecord[]) {
	for (const record of records) {
		if (record.target instanceof HTMLStyleElement) return true;
		if (
			record.type === 'attributes' &&
			record.target instanceof Element &&
			needsResolution(record.target)
		)
			return true;
		for (const node of record.addedNodes) {
			if (node instanceof Element && (node.matches('style,link') || checkTree(node)))
				return true;
		}
		for (const node of record.removedNodes) {
			if (node instanceof Element && node.matches('style,link')) return true;
		}
	}
	return false;
}

export function renderRules(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Tuning,
	refresh: () => void
) {
	const plan = compileRules(doc, output, tuning);
	if (!plan || checkTree(doc.documentElement)) return;
	output.replaceSync(plan.css);
	doc.adoptedStyleSheets.push(output);
	const coverage = plan.verify
		? watchCoverage(doc, plan.backgrounds, plan.inks, refresh)
		: undefined;
	if (plan.verify && !coverage) {
		doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((sheet) => sheet !== output);
		output.replaceSync('');
		return;
	}
	const observer = new MutationObserver((records) => {
		if (changedInputs(records)) refresh();
		else coverage?.schedule();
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
			observer.disconnect();
			coverage?.stop();
		},
	};
}
