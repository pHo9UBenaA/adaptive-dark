import { colorReader } from './colors';
import type { Corrections } from './corrections';
import type { formState } from './form-state';

// Unknown inputs can affect distant elements. Keep both sheets active across slices.
export function watchCoverage(
	scope: Document | ShadowRoot,
	corrections: Pick<Corrections, 'check' | 'sample' | 'publish'>,
	restore: () => void,
	watchForms: ReturnType<typeof formState>
) {
	const doc = scope instanceof Document ? scope : scope.ownerDocument;
	let read = colorReader();
	function* candidates() {
		if (scope instanceof Document) {
			yield scope.documentElement;
			yield scope.body;
		}
		const root = scope instanceof Document ? scope.body : scope;
		for (const node of root.querySelectorAll('*')) if (node instanceof HTMLElement) yield node;
	}
	for (const node of candidates()) corrections.check(node, read);
	const controller = new AbortController();
	let frame = 0;
	let pending = false;
	let scan: ReturnType<typeof candidates> | undefined;

	function check() {
		frame = 0;
		if (doc.hidden) return;
		if (!scan) {
			read = colorReader();
			scan = candidates();
			pending = false;
		}
		const deadline = performance.now() + 2;
		const batch: HTMLElement[] = [];
		const inspect = (node: HTMLElement) => corrections.check(node, read);
		try {
			while (scan) {
				batch.length = 0;
				for (let count = 0; count < 128; count++) {
					const next = scan.next();
					if (next.done) {
						scan = undefined;
						break;
					}
					if (next.value.getRootNode() === scope) batch.push(next.value);
				}
				corrections.sample(batch, inspect, true);
				if (performance.now() >= deadline) break;
			}
			if (!scan) corrections.publish();
			if (scan || pending) frame = requestAnimationFrame(check);
		} catch (error) {
			restore();
			throw error;
		}
	}
	function schedule() {
		pending = true;
		if (!frame && !doc.hidden) frame = requestAnimationFrame(check);
	}
	for (const type of [
		'pointerover',
		'pointerout',
		'pointerdown',
		'pointerup',
		'focusin',
		'focusout',
		'change',
	])
		scope.addEventListener(type, schedule, { capture: true, signal: controller.signal });
	const stopForms = watchForms(scope, schedule);
	doc.addEventListener('visibilitychange', schedule, { signal: controller.signal });
	return {
		schedule,
		stop() {
			stopForms();
			controller.abort();
			cancelAnimationFrame(frame);
		},
	};
}
