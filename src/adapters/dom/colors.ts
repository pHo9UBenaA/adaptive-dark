import type { RGB } from '../../domain/palette';
import type { Paint } from '../../domain/rendering';
import { accent } from '../../domain/theme';

export function rgb(color: RGB) {
	return `rgb(${color.join(', ')})`;
}

function parse(value: string): Paint | undefined {
	const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
	if (match) {
		const alpha = Number(match[4] ?? 1);
		return alpha
			? { color: [Number(match[1]), Number(match[2]), Number(match[3])], alpha }
			: undefined;
	}

	// Canvas premultiplies the 8-bit channels. Decode translucent computed OKLab
	// as opaque before using the original alpha to estimate text contrast.
	const lab = /^(oklab\([^()/]+) \/ (0(?:\.\d+)?|1)\)$/.exec(value);
	if (lab) {
		const alpha = Number(lab[2]);
		const opaque = parse(`${lab[1]})`);
		return alpha && opaque ? { color: opaque.color, alpha } : undefined;
	}

	// Let the browser gamut-map modern CSS, without sampling any page pixels.
	const pixel = new OffscreenCanvas(1, 1).getContext('2d');
	if (!pixel) return undefined;
	pixel.fillStyle = 'transparent';
	pixel.fillStyle = value;
	pixel.fillRect(0, 0, 1, 1);
	const { data } = pixel.getImageData(0, 0, 1, 1);
	const bytes = new DataView(data.buffer, data.byteOffset, 4);
	const alpha = bytes.getUint8(3) / 255;
	return alpha
		? { color: [bytes.getUint8(0), bytes.getUint8(1), bytes.getUint8(2)], alpha }
		: undefined;
}

export function colorReader() {
	const cache = new Map<string, Paint | undefined>();
	return (value: string) => {
		if (!cache.has(value)) cache.set(value, parse(value));
		return cache.get(value);
	};
}

export type ColorReader = ReturnType<typeof colorReader>;

export const accentSelector = 'a[href],button,[role="button"]';

export function inferAccent(doc: Document, read: ColorReader) {
	const samples: RGB[] = [];
	for (const element of doc.querySelectorAll(accentSelector)) {
		const style = getComputedStyle(element);
		const paint = read(element.matches('a[href]') ? style.color : style.backgroundColor);
		if (paint) samples.push(paint.color);
	}
	return accent(samples);
}
