import { recolor, type RGB, type Tuning } from '../../domain/palette';
import { channelCeiling, lightStop } from '../../domain/rendering';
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
		if (!source || !lightStop(source.color)) {
			eligible = false;
			return stop;
		}
		const color = recolor(source.color, page ? 'page' : 'surface', upper, tuning);
		upper = channelCeiling(upper, color);
		return `rgb(${color.join(', ')})`;
	});
	return eligible && transformed !== image ? { image: transformed, upper } : undefined;
}
