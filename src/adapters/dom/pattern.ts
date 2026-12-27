// A new Image can repeat a request even for a URL the page has already displayed.
export function hasLightTile(doc: Document, style: CSSStyleDeclaration) {
	if (
		style.backgroundRepeat !== 'repeat' ||
		style.backgroundSize !== 'auto' ||
		style.backgroundBlendMode !== 'normal' ||
		style.backgroundAttachment !== 'scroll' ||
		!style.backgroundImage.startsWith('url(')
	)
		return false;
	const root = getComputedStyle(doc.documentElement);
	if (root.backgroundImage !== 'none' || root.backgroundColor !== 'rgba(0, 0, 0, 0)')
		return false;
	for (const image of doc.images) {
		if (!image.complete || `url("${image.currentSrc}")` !== style.backgroundImage) continue;
		const { naturalWidth: width, naturalHeight: height } = image;
		if (!width || !height || width > 128 || height > 128) return false;
		const context = new OffscreenCanvas(width, height).getContext('2d');
		if (!context) return false;
		try {
			context.drawImage(image, 0, 0, width, height);
			return isLightTile(context.getImageData(0, 0, width, height).data);
		} catch {
			// Cross-origin or newly invalidated images must remain untouched.
			return false;
		}
	}
	return false;
}

function isLightTile(pixels: Uint8ClampedArray) {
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
}
