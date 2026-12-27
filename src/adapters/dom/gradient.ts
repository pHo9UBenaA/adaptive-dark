import { recolor, type RGB, type Tuning } from '../../domain/palette';
import type { ColorReader } from './colors';

// Only a single, fully covering sRGB gradient has a useful channel-wise bound.
// Leave layered images, non-default interpolation and nested color functions alone.
const singleGradient =
	/^(?:repeating-)?(?:linear|radial|conic)-gradient\((?:[^()]|rgb\([\d, ]+\))+\)$/;

export function lightGradient(
	style: CSSStyleDeclaration,
	page: boolean,
	tuning: Tuning,
	read: ColorReader
) {
	const image = style.backgroundImage;
	if (
		!singleGradient.test(image) ||
		image.includes(' in ') ||
		image.includes('(in ') ||
		style.backgroundClip !== 'border-box' ||
		style.backgroundSize !== 'auto' ||
		style.backgroundRepeat !== 'repeat' ||
		style.backgroundBlendMode !== 'normal'
	)
		return;
	let upper: RGB = [0, 0, 0];
	let eligible = true;
	const transformed = image.replace(/rgb\([\d, ]+\)/g, (stop) => {
		const source = read(stop);
		if (!source || Math.min(...source.color) < 160) {
			eligible = false;
			return stop;
		}
		const [r, g, b] = recolor(source.color, page ? 'page' : 'surface', upper, tuning);
		upper = [Math.max(upper[0], r), Math.max(upper[1], g), Math.max(upper[2], b)];
		return `rgb(${r}, ${g}, ${b})`;
	});
	return eligible && transformed !== image ? { image: transformed, upper } : undefined;
}
