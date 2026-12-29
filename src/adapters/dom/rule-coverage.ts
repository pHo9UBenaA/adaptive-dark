import { contrast, luminance, meetsContrast } from '../../domain/palette';
import { textOpacity } from '../../domain/theme';
import { colorReader } from './colors';
import type { Corrections } from './corrections';
import type { compileRules } from './rule-palette';

// Inherited variables and unreadable rules can change distant elements.
// Inspect the displayed colors without suspending the output sheet.
export function watchCoverage(
	doc: Document,
	{ backgrounds, inks }: NonNullable<ReturnType<typeof compileRules>>,
	corrections: Corrections,
	refresh: () => void
) {
	let read = colorReader();
	function backdrop(element: Element | null) {
		for (let node = element; node; node = node.parentElement) {
			// The parent's correction may still be queued in this same batch.
			const planned = corrections.background(node);
			if (planned) return planned;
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
			const surface = read(fill);
			if (
				!fill.startsWith('oklab(') ||
				surface?.alpha !== 1 ||
				luminance(surface.color) >= 0.18
			) {
				// A currentColor surface can already contain the transformed ink.
				if (inks.has(fill)) return true;
				const backing = element.parentElement ? backdrop(element.parentElement) : undefined;
				return !corrections.resolve(element, read, ink, backing ?? [0, 0, 0], fill);
			}
		}
		const text = read(ink);
		if (!text) {
			corrections.releaseInk(element);
			return false;
		}
		const surface = read(fill)?.color ?? backdrop(element.parentElement);
		if (!surface) return true;
		if (!meetsContrast(contrast(text.color, surface), 'text'))
			return !corrections.resolve(element, read, ink, surface);
		const minimum = textOpacity(text.color, surface, text.alpha);
		if (minimum > text.alpha) {
			if (corrections.raiseOpacity(element, style, minimum)) return false;
			return !corrections.resolve(element, read, ink, surface);
		}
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
		// Returning from a for-of loop would close the generator between frames.
		const batch: HTMLElement[] = [];
		while (true) {
			batch.length = 0;
			for (let count = 0; count < 128; count++) {
				const next = scan.next();
				if (next.done) {
					scan = undefined;
					break;
				}
				if (next.value.isConnected) batch.push(next.value);
			}
			if (corrections.recheck(batch, uncovered)) return refresh();
			if (!scan) break;
			if (performance.now() >= deadline) {
				// Do not leave an already detected exception uncorrected across a paint.
				corrections.publish();
				frame = requestAnimationFrame(check);
				return;
			}
		}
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
