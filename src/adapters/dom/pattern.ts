const maxSide = 128;
const maxBytes = 256 * 1024;
const maxCandidates = 8;

type Decoration = 'tile' | 'edge';

function isLightTile(image: HTMLImageElement | ImageBitmap) {
	const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
	const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
	if (!width || !height || width > maxSide || height > maxSide) return false;
	const context = new OffscreenCanvas(width, height).getContext('2d');
	if (!context) return false;
	try {
		context.drawImage(image, 0, 0, width, height);
		const pixels = context.getImageData(0, 0, width, height).data;
		const bytes = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
		let varied = false;
		for (let i = 0; i < bytes.byteLength; i += 4) {
			const gray = bytes.getUint8(i);
			if (
				gray < 240 ||
				bytes.getUint8(i + 1) !== gray ||
				bytes.getUint8(i + 2) !== gray ||
				bytes.getUint8(i + 3) !== 255
			)
				return false;
			if (gray !== pixels[0]) varied = true;
		}
		return varied;
	} catch {
		// A page-owned image can taint the canvas, even if the CSS URL looks local.
		return false;
	}
}

function decoration(element: Element, style: CSSStyleDeclaration): Decoration | undefined {
	if (
		style.backgroundSize !== 'auto' ||
		style.backgroundBlendMode !== 'normal' ||
		style.backgroundAttachment !== 'scroll' ||
		style.backgroundClip.split(',')[0] !== 'border-box'
	)
		return;
	const doc = element.ownerDocument;
	if (element === doc.body && style.backgroundRepeat === 'repeat') {
		const root = getComputedStyle(doc.documentElement);
		if (root.backgroundImage === 'none' && root.backgroundColor === 'rgba(0, 0, 0, 0)')
			return 'tile';
	}
	if (
		style.backgroundRepeat === 'repeat-x' &&
		(style.backgroundPositionY === '0%' || style.backgroundPositionY === '100%') &&
		element.matches('header,footer,nav,[role=banner]') &&
		style.backgroundColor.startsWith('rgb(')
	)
		return 'edge';
	return undefined;
}

async function inspect(url: string, kind: Decoration, signal: AbortSignal) {
	const response = await fetch(url, {
		cache: 'force-cache',
		mode: 'same-origin',
		redirect: 'error',
		signal,
	});
	if (!response.ok || !response.body) return false;
	const reader = response.body.getReader();
	const bytes = new Uint8Array(maxBytes);
	let length = 0;
	while (true) {
		const { value, done } = await reader.read();
		if (done) break;
		if (length + value.length > maxBytes) {
			await reader.cancel();
			return false;
		}
		bytes.set(value, length);
		length += value.length;
	}
	const header = new DataView(bytes.buffer);
	const png = header.getUint32(0) === 0x89504e47;
	if (kind === 'edge') {
		// Only the intrinsic height is needed. Leave the separator pixels and any animation intact.
		const gif = header.getUint32(0) === 0x47494638;
		const height = png ? header.getUint32(20) : gif ? header.getUint16(8, true) : 0;
		return height > 0 && height <= 4;
	}
	if (!png || header.getUint32(16) > maxSide || header.getUint32(20) > maxSide) return false;
	signal.throwIfAborted();
	const bitmap = await createImageBitmap(new Blob([bytes.subarray(0, length)]));
	try {
		return isLightTile(bitmap);
	} finally {
		bitmap.close();
	}
}

export function createPatternReader(doc: Document) {
	const decisions = new Map<string, boolean>();
	const active = new Map<string, AbortController>();
	let notify: (() => void) | undefined;

	function read(element: Element, style: CSSStyleDeclaration) {
		const kind = decoration(element, style);
		if (!kind) return;
		const url = /^url\("([^"\\]+)"\)$/.exec(style.backgroundImage)?.[1];
		if (!url) return;
		if (kind === 'tile') {
			for (const image of doc.images) {
				if (image.complete && image.currentSrc === url)
					return isLightTile(image) ? kind : undefined;
			}
		}
		if (!url.startsWith(`${doc.location.origin}/`)) return;
		const path = new URL(url).pathname.toLowerCase();
		if (!path.endsWith('.png') && !(kind === 'edge' && path.endsWith('.gif'))) return;
		const key = `${kind}:${url}`;
		if (decisions.has(key)) return decisions.get(key) ? kind : undefined;
		if (active.has(key) || decisions.size + active.size >= maxCandidates) return;
		const controller = new AbortController();
		active.set(key, controller);
		void inspect(url, kind, controller.signal)
			.catch(() => false)
			.then((matches) => {
				if (active.get(key) !== controller) return;
				active.delete(key);
				decisions.set(key, matches);
				if (matches) notify?.();
			});
		return undefined;
	}

	return {
		read,
		onReady(refresh: () => void) {
			notify = refresh;
		},
		stop() {
			notify = undefined;
			for (const controller of active.values()) controller.abort();
			active.clear();
		},
	};
}
