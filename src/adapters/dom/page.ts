import { luminance, recolor, type RGB, type Tuning } from '../../domain/palette';
import { blend, textOpacity } from '../../domain/theme';
import type { Page } from '../../ports/page';
import { colorReader, inferAccent, type ColorReader } from './colors';
import { watchStylesheets } from './stylesheets';

const white: RGB = [255, 255, 255];
const black: RGB = [0, 0, 0];

const media = 'img,video,canvas,svg,iframe,object,embed,picture,script,style,link,meta,head';

type Backdrop = RGB | 'unknown' | 'isolated';

function boundary(
	element: Element,
	style: CSSStyleDeclaration,
	inherited: Backdrop
): Backdrop | undefined {
	if (
		inherited === 'isolated' ||
		style.opacity !== '1' ||
		style.mixBlendMode !== 'normal' ||
		style.maskImage !== 'none'
	)
		return 'isolated';
	if (style.backgroundImage !== 'none') return 'unknown';
	if (
		element instanceof HTMLElement &&
		(element.style.getPropertyPriority('background-color') ||
			element.style.getPropertyPriority('color'))
	)
		return 'unknown';
	// Painting a transparent root stops the body image from covering the viewport.
	const doc = element.ownerDocument;
	if (
		element === doc.documentElement &&
		style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
		getComputedStyle(doc.body).backgroundImage !== 'none'
	)
		return 'unknown';
	return undefined;
}

function describe(
	element: Element,
	style: CSSStyleDeclaration,
	inherited: Backdrop,
	tuning: Tuning,
	read: ColorReader,
	accent: RGB | undefined
) {
	const root = element === element.ownerDocument.documentElement;
	const page = root || element === element.ownerDocument.body;
	const source = read(style.backgroundColor) ?? (root ? { color: white, alpha: 1 } : undefined);
	const blocked = boundary(element, style, inherited);
	if (blocked || (inherited === 'unknown' && source?.alpha !== 1)) {
		// A changed ancestor must not lighten inherited text over an untouched image.
		const rule = typeof inherited === 'string' ? '' : `color:${style.color}!important`;
		return { background: blocked ?? inherited, rule };
	}
	const base = typeof inherited === 'string' ? black : inherited;
	const declarations: string[] = [];
	const set = (property: string, color: RGB, alpha = 1) =>
		declarations.push(`${property}:rgb(${color.join(' ')} / ${alpha})!important`);
	let background = base;
	if (source) {
		const { color, alpha } = source;
		let surface = recolor(color, page ? 'page' : 'surface', base, tuning);
		if (element.matches('dialog,[role=dialog],[popover]'))
			surface = blend(white, surface, 0.06);
		if (accent && !(page && tuning.oled) && Math.max(...color) - Math.min(...color) < 12)
			surface = blend(accent, surface, (0.03 * tuning.saturation) / 100);
		set('background-color', surface, alpha);
		background = alpha === 1 ? surface : blend(surface, base, alpha);
	}

	const foreground = read(style.color);
	if (foreground) {
		const text = recolor(foreground.color, 'text', background, tuning);
		set('color', text, textOpacity(text, background, foreground.alpha));
	}

	for (const side of ['top', 'right', 'bottom', 'left']) {
		const border = `border-${side}`;
		if (style.getPropertyValue(`${border}-style`) === 'none') continue;
		const paint = read(style.getPropertyValue(`${border}-color`));
		if (paint)
			set(`${border}-color`, recolor(paint.color, 'border', background, tuning), paint.alpha);
	}

	if (root) declarations.push('color-scheme:dark');
	return { background, rule: declarations.join(';') };
}

export function createPage(doc: Document): Page {
	const attribute = `data-ad-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`;
	const sheet = new CSSStyleSheet({ media: 'screen' });
	const painted = new Map<Element, Backdrop>();
	const tokens = new Map<string, string>();
	let frame = 0;
	let theme: MutationObserver | undefined;
	let refreshFrame = 0;
	let refreshTheme: (() => void) | undefined;
	let stopSheets: (() => void) | undefined;

	function watchTheme(refresh: () => void) {
		refreshTheme = refresh;
		stopSheets ??= watchStylesheets(doc, () => [doc], sheet, refresh);
		theme = new MutationObserver(() => {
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
	const scopes = new Map<Document | ShadowRoot, () => void>();

	function release(scope: Document | ShadowRoot) {
		scopes.get(scope)?.();
		scopes.delete(scope);
		scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((item) => item !== sheet);
	}

	function restore() {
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
		tokens.clear();
		sheet.replaceSync('');
	}

	function apply(tuning: Tuning) {
		restore();
		const pending = new Set<Element>();
		let accent: RGB | undefined;

		function paint(root: Element) {
			const read = colorReader();
			if (root === doc.documentElement) accent = inferAccent(doc, read);
			const elements = [root, ...root.querySelectorAll('*')];
			const changes = [];
			for (const element of elements) {
				if (element.closest(media)) continue;
				const container = element.parentNode;
				const parent =
					container instanceof ShadowRoot ? container.host : element.parentElement;
				if (parent && !painted.has(parent)) continue;
				const style = getComputedStyle(element);
				const inherited = parent ? (painted.get(parent) ?? black) : black;
				const { background, rule } = describe(
					element,
					style,
					inherited,
					tuning,
					read,
					accent
				);
				painted.set(element, background);
				if (rule) changes.push({ element, rule });
				const shadow = element.shadowRoot;
				if (shadow) {
					watch(shadow);
					for (const child of shadow.querySelectorAll('*')) elements.push(child);
				}
			}

			for (const { element, rule } of changes) {
				let token = tokens.get(rule);
				if (!token) {
					token = String(tokens.size + 1);
					sheet.insertRule(`[${attribute}="${token}"]{${rule}}`, sheet.cssRules.length);
					tokens.set(rule, token);
				}
				element.setAttribute(attribute, token);
			}
		}

		function clear(root: Element) {
			for (const node of [root, ...root.querySelectorAll('*')]) {
				const shadow = node.shadowRoot;
				if (shadow && scopes.has(shadow)) {
					release(shadow);
					for (const child of shadow.children) clear(child);
				}
				node.removeAttribute(attribute);
				painted.delete(node);
			}
		}

		function flush() {
			frame = 0;
			// Never sample our transformed colors as the next input palette.
			sheet.disabled = true;
			try {
				for (const root of pending) {
					clear(root);
					if (root.isConnected) paint(root);
				}
				pending.clear();
				sheet.disabled = false;
			} catch (error) {
				restore();
				throw error;
			}
		}

		function schedule() {
			if (!frame && pending.size) frame = requestAnimationFrame(flush);
		}

		function interaction(event: Event) {
			if (!(event.target instanceof Element)) return;
			const control = event.target.closest(
				'a,button,input,textarea,select,summary,[role=button],[tabindex]'
			);
			if (control) {
				pending.add(control);
				schedule();
			}
		}

		function mutations(records: MutationRecord[]) {
			for (const record of records) {
				if (record.target instanceof HTMLStyleElement) pending.add(doc.documentElement);
				else if (record.type === 'attributes' && record.target instanceof Element)
					pending.add(record.target === doc.body ? doc.documentElement : record.target);
				for (const node of [...record.addedNodes, ...record.removedNodes]) {
					if (node instanceof Element)
						pending.add(node.matches('style,link') ? doc.documentElement : node);
				}
			}
			schedule();
		}

		function watch(scope: Document | ShadowRoot) {
			const observer = new MutationObserver(mutations);
			const controller = new AbortController();
			scopes.set(scope, () => {
				observer.disconnect();
				controller.abort();
			});
			for (const type of [
				'focusin',
				'focusout',
				'pointerover',
				'pointerout',
				'pointerdown',
				'pointerup',
				'change',
			])
				scope.addEventListener(type, interaction, {
					signal: controller.signal,
					capture: true,
				});
			scope.adoptedStyleSheets.push(sheet);
			observer.observe(scope, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: [
					'class',
					'style',
					'data-theme',
					'hidden',
					'disabled',
					'aria-selected',
					'aria-pressed',
				],
			});
		}

		watch(doc);
		pending.add(doc.documentElement);
		flush();
		try {
			stopSheets = watchStylesheets(
				doc,
				() => scopes.keys(),
				sheet,
				() => {
					if (refreshTheme) refreshTheme();
					else apply(tuning);
				}
			);
		} catch (error) {
			restore();
			throw error;
		}
	}

	return {
		restore,
		apply,
		watchTheme,
		dark() {
			const read = colorReader();
			const root = getComputedStyle(doc.documentElement);
			const canvas = root.colorScheme === 'dark' ? black : white;
			const base = read(root.backgroundColor);
			const backdrop = base ? blend(base.color, canvas, base.alpha) : canvas;
			const body = read(getComputedStyle(doc.body).backgroundColor);
			return luminance(body ? blend(body.color, backdrop, body.alpha) : backdrop) < 0.18;
		},
	};
}
