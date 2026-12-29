import { luminance, type RGB, type Tuning } from '../../domain/palette';
import { blend } from '../../domain/theme';
import type { Page } from '../../ports/page';
import { colorReader, inferAccent } from './colors';
import { motionPlan } from './motion';
import { layers } from './overlap';
import { black, createPainter, type Paint } from './paint';
import { createPatternReader } from './pattern';
import { renderRules } from './rule-rendering';
import { createSampler } from './sampling';
import { animationSheet, dependencies, type MutationScope, watchStylesheets } from './stylesheets';
import { transitionTargets } from './transitions';

const white: RGB = [255, 255, 255];
const media = new Set([
	'img',
	'video',
	'canvas',
	'svg',
	'iframe',
	'object',
	'embed',
	'picture',
	'script',
	'style',
	'link',
	'meta',
	'head',
]);
type Scope = Document | ShadowRoot;

function parentOf(element: Element) {
	const container = element.parentNode;
	return container instanceof ShadowRoot ? container.host : element.parentElement;
}

// SPA navigation often updates the title and script tags without changing the theme.
function mayChangeTheme(record: MutationRecord) {
	const target = record.target instanceof Element ? record.target : record.target.parentElement;
	if (target instanceof HTMLTitleElement || target instanceof HTMLScriptElement) return false;
	if (!(target instanceof HTMLHeadElement)) return true;
	return [...record.addedNodes, ...record.removedNodes].some(
		(node) => !(node instanceof HTMLTitleElement || node instanceof HTMLScriptElement)
	);
}

export function createPage(doc: Document): Page {
	const attribute = `data-ad-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
	const sheet = new CSSStyleSheet({ media: 'screen' });
	const patterns = createPatternReader(doc);
	const keyframes = animationSheet();
	const painted = new Map<Element, Paint>();
	const scopes = new Map<Scope, { stop: () => void; rescan?: () => void }>();
	let sampler: ReturnType<typeof createSampler> | undefined;
	let sizes: ResizeObserver | undefined;
	let beforePaint: ResizeObserver | undefined;
	let frame = 0;
	let theme: MutationObserver | undefined;
	let refreshFrame = 0;
	let refreshTheme: (() => void) | undefined;
	let stopSheets: (() => void) | undefined;

	function watchTheme(refresh: () => void) {
		refreshTheme = refresh;
		stopSheets ??= watchStylesheets(doc, () => [doc], sheet, refresh);
		theme = new MutationObserver((records) => {
			if (!records.some(mayChangeTheme)) return;
			cancelAnimationFrame(refreshFrame);
			refreshFrame = requestAnimationFrame(refresh);
		});
		const options = {
			attributes: true,
			attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode'],
		};
		theme.observe(doc.documentElement, { ...options, childList: true });
		theme.observe(doc.body, options);
		theme.observe(doc.head, { childList: true, subtree: true, characterData: true });
	}

	function release(scope: Scope) {
		scopes.get(scope)?.stop();
		scopes.delete(scope);
		scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter(
			(item) => item !== sheet && item !== keyframes
		);
	}

	function restore() {
		patterns.stop();
		resetOutput();
		if (sheet.cssRules.length) sheet.replaceSync('');
		if (keyframes.cssRules.length) keyframes.replaceSync('');
	}

	function resetOutput() {
		sampler?.stop();
		sampler = undefined;
		sizes?.disconnect();
		sizes = undefined;
		beforePaint?.disconnect();
		beforePaint = undefined;
		stopSheets?.();
		stopSheets = undefined;
		refreshTheme = undefined;
		theme?.disconnect();
		cancelAnimationFrame(refreshFrame);
		for (const scope of scopes.keys()) release(scope);
		cancelAnimationFrame(frame);
		frame = 0;
		for (const node of painted.keys()) node.removeAttribute(attribute);
		painted.clear();
		if (sheet.disabled) sheet.disabled = false;
		if (keyframes.disabled) keyframes.disabled = false;
	}

	function apply(tuning: Tuning) {
		resetOutput();
		function refresh() {
			if (refreshTheme) refreshTheme();
			else apply(tuning);
		}

		try {
			const hints = dependencies(doc, sheet);
			const rules =
				hints.mutationScope === 'document'
					? renderRules(doc, sheet, tuning, refresh)
					: undefined;
			if (rules) scopes.set(doc, rules);
			else applyResolved(tuning, hints);
			stopSheets = watchStylesheets(
				doc,
				() => scopes.keys(),
				sheet,
				refresh,
				() => {
					rules?.poll?.();
					return sampler?.changed() ?? false;
				}
			);
		} catch (error) {
			release(doc);
			restore();
			throw error;
		}
	}

	function applyResolved(tuning: Tuning, initial: ReturnType<typeof dependencies>) {
		const pending = new Set<Element>();
		const layered = new WeakSet<Element>();
		function enqueue(node: Element) {
			const parent = node.parentElement;
			pending.add(parent && (layered.has(parent) || layers(parent)) ? parent : node);
		}
		patterns.onReady(() => {
			pending.add(doc.documentElement);
			schedule();
		});
		const tokens = new Map<string, { id: string; users: number; css: string }>();
		let verifyPairs = false;
		let generated = false;
		let containers = false;
		let nextToken = 0;
		let rulesChanged = sheet.cssRules.length > 0;
		let motionCSS = '';
		let accent: RGB | undefined;
		let checkAccent = false;

		function unbind(node: Element) {
			const old = painted.get(node);
			if (!old) return;
			const token = tokens.get(old.rule);
			if (token) token.users--;
			painted.delete(node);
		}

		function bind(element: Element, rule: string) {
			if (!rule) {
				element.removeAttribute(attribute);
				return;
			}
			let token = tokens.get(rule);
			if (!token) {
				const id = String(++nextToken);
				const css = `[${attribute}="${id}"]{${rule}}`;
				rulesChanged = true;
				token = { id, users: 0, css };
				tokens.set(rule, token);
			}
			token.users++;
			element.setAttribute(attribute, token.id);
		}

		function clear(root: Element) {
			for (const node of [root, ...root.querySelectorAll('*')]) {
				const shadow = node.shadowRoot;
				if (shadow && scopes.has(shadow)) {
					release(shadow);
					for (const child of shadow.children) clear(child);
				}
				sampler?.forget(node);
				sizes?.unobserve(node);
				node.removeAttribute(attribute);
				unbind(node);
			}
		}

		function update(protectedPairs?: ReadonlySet<Element>) {
			const animations = doc.getAnimations();
			const motion = motionPlan(doc, sheet, tuning, animations);
			if (motion.css !== motionCSS) {
				keyframes.replaceSync(motion.css);
				motionCSS = motion.css;
				if (motionCSS && !doc.adoptedStyleSheets.includes(keyframes))
					doc.adoptedStyleSheets.push(keyframes);
				// A newly incompatible consumer changes the backing for every user of that name.
				for (const target of motion.targets.keys()) enqueue(target);
			}
			if (checkAccent || pending.has(doc.documentElement)) {
				const next = inferAccent(doc, colorReader());
				if (next?.join() !== accent?.join()) pending.add(doc.documentElement);
				accent = next;
				checkAccent = false;
			}
			const elements: Element[] = [];
			for (const root of pending) {
				if (!root.isConnected || root.ownerDocument !== doc) {
					clear(root);
					continue;
				}
				let parent = parentOf(root);
				while (parent && !pending.has(parent)) parent = parentOf(parent);
				if (parent) continue;
				elements.push(root);
				for (const child of root.querySelectorAll('*')) elements.push(child);
			}
			if (pending.has(doc.documentElement)) {
				sampler?.stop();
				sampler = undefined;
				verifyPairs = false;
				generated = false;
				containers = false;
				for (const scope of scopes.values()) scope.rescan?.();
			}
			pending.clear();
			const paint = createPainter(
				tuning,
				accent,
				patterns.read,
				transitionTargets(doc, animations),
				motion.targets
			);
			const changes: Element[] = [];
			const backing = new Map<Element, Element>();
			const preserve = new Set<Element>();
			let remainingPairs = 32;
			for (const element of elements) {
				const parent = parentOf(element);
				const source = backing.get(element) ?? parent;
				const inherited = source ? painted.get(source)?.background : black;
				if (!inherited || media.has(element.localName)) {
					if (painted.has(element)) {
						unbind(element);
						changes.push(element);
					}
					continue;
				}
				const pair = layers(element, remainingPairs > 0);
				if (pair) {
					remainingPairs--;
					layered.add(element);
					if (
						pair.covered &&
						!protectedPairs?.has(pair.backing) &&
						!protectedPairs?.has(pair.label)
					)
						backing.set(pair.label, pair.backing);
					else {
						preserve.add(pair.backing);
						preserve.add(pair.label);
					}
				} else layered.delete(element);
				if (
					(parent && layered.has(parent)) ||
					(containers && getComputedStyle(element).containerType !== 'normal')
				) {
					sizes ??= new ResizeObserver((entries) => {
						for (const entry of entries) enqueue(entry.target);
						schedule();
					});
					sizes.observe(element);
				} else sizes?.unobserve(element);
				sampler?.record(element);
				const result = paint(
					element,
					inherited,
					preserve.has(element) || protectedPairs?.has(element),
					generated
				);
				if (painted.get(element)?.rule !== result.rule) {
					unbind(element);
					changes.push(element);
				}
				painted.set(element, result);
				const shadow = element.shadowRoot;
				if (shadow) {
					if (!scopes.has(shadow)) watch(shadow).rescan();
					for (const child of shadow.querySelectorAll('*')) elements.push(child);
				}
			}
			for (const node of changes) bind(node, painted.get(node)?.rule ?? '');
			for (const [rule, token] of tokens) {
				if (token.users) continue;
				tokens.delete(rule);
				rulesChanged = true;
			}
			if (rulesChanged) {
				sheet.replaceSync([...tokens.values()].map((token) => token.css).join(''));
				rulesChanged = false;
			}
			return elements;
		}

		function conflicts(elements: Element[]) {
			const expected = new Map<string, CSSStyleDeclaration>();
			const locked = new Set<Element>();
			const targets = transitionTargets(doc);
			for (const element of elements) {
				const result = painted.get(element);
				if (!result || typeof result.background === 'string') continue;
				let pair = expected.get(result.rule);
				if (!pair) {
					pair = doc.createElement('span').style;
					pair.cssText = result.rule;
					expected.set(result.rule, pair);
				}
				const actual = getComputedStyle(element);
				const end = targets.get(element);
				if (
					(pair.color && pair.color !== (end?.get('color') ?? actual.color)) ||
					(pair.backgroundColor &&
						pair.backgroundColor !==
							(end?.get('background-color') ?? actual.backgroundColor))
				)
					locked.add(element);
			}
			return locked;
		}

		function flush() {
			beforePaint?.disconnect();
			frame = 0;
			// Never sample our transformed colors as the next input palette.
			sheet.disabled = true;
			keyframes.disabled = true;
			try {
				const elements = update();
				keyframes.disabled = false;
				sheet.disabled = false;
				if (!verifyPairs) return;
				const locked = conflicts(elements);
				if (!locked.size) return;
				// Withdraw both colors together. Retry once, never escalate specificity.
				for (const element of locked) enqueue(element);
				sheet.disabled = true;
				keyframes.disabled = true;
				update(locked);
				keyframes.disabled = false;
				sheet.disabled = false;
			} catch (error) {
				restore();
				throw error;
			}
		}

		function schedule() {
			if (!frame && pending.size) frame = requestAnimationFrame(flush);
		}

		function interaction(event: Event, relational: boolean) {
			if (!(event.target instanceof Element)) return;
			const control = event.target.closest(
				'a,button,input,textarea,select,summary,[role=button],[tabindex]'
			);
			const target = relational ? doc.documentElement : control;
			if (target) {
				enqueue(target);
				schedule();
			}
		}

		let lastInsertion: CSSNumberish | null | undefined;
		function mutations(records: MutationRecord[], scope: MutationScope) {
			if (scope === 'document') pending.add(doc.documentElement);
			else if (scope !== 'local') checkAccent = true;
			let stylesheet = false;
			for (const record of records) {
				if (record.target instanceof HTMLStyleElement) stylesheet = true;
				else if (record.type === 'attributes' && record.target instanceof Element) {
					const target = scope === 'local' ? record.target : parentOf(record.target);
					enqueue(record.target === doc.body || !target ? doc.documentElement : target);
				} else if (scope === 'siblings' || (scope === 'forward' && record.nextSibling))
					pending.add(
						record.target instanceof Element ? record.target : doc.documentElement
					);
				else if (
					record.target instanceof Element &&
					(layered.has(record.target) || layers(record.target))
				)
					pending.add(record.target);
				for (const node of [...record.addedNodes, ...record.removedNodes]) {
					if (!(node instanceof Element)) continue;
					if (node.matches('style,link')) stylesheet = true;
					else pending.add(node);
				}
			}
			if (stylesheet) pending.add(doc.documentElement);
			if (!pending.size) return;
			const additions = records.every((record) => record.addedNodes.length > 0);
			const now = doc.timeline.currentTime;
			if (!frame && additions && (stylesheet || now !== lastInsertion)) {
				lastInsertion = now;
				flush();
				return;
			}
			schedule();
			if (!additions) return;
			// Inside a site's frame callback the next rAF is too late. Resize delivery
			// gives the burst one more checkpoint before paint, even on a fixed-size root.
			beforePaint ??= new ResizeObserver(() => {
				cancelAnimationFrame(frame);
				flush();
			});
			beforePaint.observe(doc.documentElement);
		}

		function loaded(event: Event) {
			const target = event.target;
			if (
				target instanceof HTMLImageElement &&
				painted.get(doc.body)?.background === 'unknown' &&
				doc.body &&
				getComputedStyle(doc.body).backgroundImage === `url("${target.currentSrc}")`
			) {
				pending.add(doc.body);
				schedule();
			}
		}

		function watch(scope: Scope) {
			let firstScan = scope === doc ? initial : undefined;
			let mutationScope: MutationScope = 'local';
			let relatedInteraction = false;
			const onInteraction = (event: Event) => interaction(event, relatedInteraction);
			const observer = new MutationObserver((records) => mutations(records, mutationScope));
			const controller = new AbortController();
			const subscription = {
				stop() {
					observer.disconnect();
					controller.abort();
				},
				rescan() {
					const hints = firstScan ?? dependencies(scope, sheet);
					firstScan = undefined;
					if (hints.opaque) sampler ??= createSampler(attribute, parentOf);
					verifyPairs ||= hints.verifyPairs;
					generated ||= hints.generated;
					containers ||= hints.containers;
					mutationScope = hints.mutationScope;
					relatedInteraction = hints.relatedInteraction;
					observer.observe(scope, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: hints.attributes,
					});
				},
			};
			scopes.set(scope, subscription);
			for (const type of ['animationstart', 'animationend', 'animationcancel'])
				scope.addEventListener(
					type,
					(event) => {
						if (event.target instanceof Element) enqueue(event.target);
						schedule();
					},
					{ signal: controller.signal, capture: true }
				);
			for (const type of [
				'focusin',
				'focusout',
				'pointerover',
				'pointerout',
				'pointerdown',
				'pointerup',
				'change',
			])
				scope.addEventListener(type, onInteraction, {
					signal: controller.signal,
					capture: true,
				});
			if (scope === doc)
				doc.addEventListener('load', loaded, { signal: controller.signal, capture: true });
			scope.adoptedStyleSheets.push(sheet);
			return subscription;
		}

		watch(doc);
		pending.add(doc.documentElement);
		flush();
	}

	return {
		restore,
		apply,
		watchTheme,
		dark() {
			const read = colorReader();
			const root = getComputedStyle(doc.documentElement);
			const canvas = root.colorScheme === 'dark' ? black : white;
			const targets = transitionTargets(doc);
			const base = read(
				targets.get(doc.documentElement)?.get('background-color') ?? root.backgroundColor
			);
			const backdrop = base ? blend(base.color, canvas, base.alpha) : canvas;
			const body = read(
				targets.get(doc.body)?.get('background-color') ??
					getComputedStyle(doc.body).backgroundColor
			);
			return luminance(body ? blend(body.color, backdrop, body.alpha) : backdrop) < 0.18;
		},
	};
}
