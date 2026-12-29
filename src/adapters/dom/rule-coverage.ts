import { contrast, luminance, meetsContrast } from '../../domain/palette';
import { textOpacity } from '../../domain/theme';
import { colorReader } from './colors';
import type { Corrections } from './corrections';

// Inherited variables and unreadable rules can change distant elements.
// Inspect the displayed colors without suspending the output sheet.
export function watchCoverage(
	doc: Document,
	backgrounds: ReadonlySet<string>,
	inks: ReadonlySet<string>,
	corrections: Corrections,
	refresh: () => void
) {
	let read = colorReader();
	function backdrop(element: Element) {
		for (let node: Element | null = element; node; node = node.parentElement) {
			const surface = read(getComputedStyle(node).backgroundColor);
			if (surface) return surface.color;
		}
		return undefined;
	}

	function uncovered(element: HTMLElement) {
		const style = getComputedStyle(element);
		if (style.display === 'none') return false;
		if (
			style.opacity !== '1' ||
			style.backgroundImage !== 'none' ||
			style.maskImage !== 'none' ||
			style.mixBlendMode !== 'normal'
		) {
			return !corrections.protect(element);
		}
		if (corrections.covered(element)) return false;
		const fill = style.backgroundColor;
		const ink = corrections.ink(element, style);
		const known = backgrounds.has(fill);
		if (known && inks.has(ink)) {
			corrections.releaseInk(element);
			return false;
		}
		if (!known) {
			if (!fill.startsWith('oklab(')) return true;
			const surface = read(fill);
			if (surface?.alpha !== 1 || luminance(surface.color) >= 0.18) return true;
		}
		const text = read(ink);
		if (!text) {
			corrections.releaseInk(element);
			return false;
		}
		const surface = backdrop(element);
		if (!surface || !meetsContrast(contrast(text.color, surface), 'text')) return true;
		const minimum = textOpacity(text.color, surface, text.alpha);
		if (minimum > text.alpha) return !corrections.raiseOpacity(element, style, minimum);
		corrections.releaseInk(element);
		return false;
	}

	function* candidates() {
		yield doc.documentElement;
		yield doc.body;
		for (const node of doc.body.querySelectorAll('*')) {
			if (node instanceof HTMLElement) yield node;
		}
	}

	for (const element of candidates()) if (uncovered(element)) return;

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
		let count = 0;
		// Returning from a for-of loop would close the generator between frames.
		while (true) {
			const next = scan.next();
			if (next.done) break;
			if (next.value.isConnected && uncovered(next.value)) {
				refresh();
				return;
			}
			if (++count % 128 === 0 && performance.now() >= deadline) {
				frame = requestAnimationFrame(check);
				return;
			}
		}
		scan = undefined;
		corrections.publish();
		if (pending) schedule();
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
	]) {
		doc.addEventListener(type, schedule, { capture: true, signal: controller.signal });
	}

	// Scripted changes to checked/selected need not dispatch a DOM event.
	let checked = doc.querySelectorAll(':checked');
	return {
		schedule,
		poll: () => {
			const next = doc.querySelectorAll(':checked');
			if (
				next.length !== checked.length ||
				Array.from(next).some((node, i) => node !== checked[i])
			)
				schedule();
			checked = next;
		},
		stop() {
			controller.abort();
			cancelAnimationFrame(frame);
		},
	};
}
