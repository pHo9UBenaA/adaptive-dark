const maxSide = 128;
const maxBytes = 256 * 1024;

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

function pageTile(doc: Document, style: CSSStyleDeclaration) {
	if (
		style.backgroundRepeat !== 'repeat' ||
		style.backgroundSize !== 'auto' ||
		style.backgroundBlendMode !== 'normal' ||
		style.backgroundAttachment !== 'scroll'
	)
		return;
	const root = getComputedStyle(doc.documentElement);
	if (root.backgroundImage !== 'none' || root.backgroundColor !== 'rgba(0, 0, 0, 0)') return;
	return /^url\("([^"\\]+)"\)$/.exec(style.backgroundImage)?.[1];
}

async function inspect(url: string, signal: AbortSignal) {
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
	// Reject oversized PNGs before decoding: a small compressed transfer can expand substantially.
	const header = new DataView(bytes.buffer);
	if (
		header.getUint32(0) !== 0x89504e47 ||
		header.getUint32(16) > maxSide ||
		header.getUint32(20) > maxSide
	)
		return false;
	signal.throwIfAborted();
	const bitmap = await createImageBitmap(new Blob([bytes.subarray(0, length)]));
	try {
		return isLightTile(bitmap);
	} finally {
		bitmap.close();
	}
}

export function createPatternReader(doc: Document) {
	let cached: { url: string; light: boolean } | undefined;
	let active: AbortController | undefined;
	let notify: (() => void) | undefined;

	function cancel() {
		active?.abort();
		active = undefined;
	}

	function read(style: CSSStyleDeclaration) {
		const url = pageTile(doc, style);
		if (!url) return false;
		for (const image of doc.images) {
			if (image.complete && image.currentSrc === url) return isLightTile(image);
		}
		if (cached?.url === url) return cached.light;
		if (
			!url.startsWith(`${doc.location.origin}/`) ||
			!new URL(url).pathname.toLowerCase().endsWith('.png')
		)
			return false;
		cancel();
		const controller = new AbortController();
		active = controller;
		cached = { url, light: false };
		void inspect(url, controller.signal)
			.catch(() => false)
			.then((light) => {
				if (active !== controller) return;
				active = undefined;
				cached = { url, light };
				if (light) notify?.();
			});
		return false;
	}

	return {
		read,
		onReady(refresh: () => void) {
			notify = refresh;
		},
		stop() {
			notify = undefined;
			if (active) cached = undefined;
			cancel();
		},
	};
}
