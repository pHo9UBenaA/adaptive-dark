import { expect, it } from 'vitest';

import { defaults } from '../../src/domain/palette';
import {
	renderingPolicy,
	sharedColors,
	mapSurface,
	correctedInk,
	darkPage,
	isDark,
	readableOpacity,
	brighter,
	channelCeiling,
	lightStop,
	lightTile,
} from '../../src/domain/rendering';

it('classifies the visible page after layering root and body over the canvas', () => {
	const black = [0, 0, 0] as const;
	const white = [255, 255, 255] as const;
	expect(isDark([117, 117, 117])).toBe(true);
	expect(isDark([118, 118, 118])).toBe(false);
	expect(darkPage(black, undefined, undefined)).toBe(true);
	const root = { color: black, alpha: 0.75 };
	expect(darkPage(white, root, { color: white, alpha: 0.25 })).toBe(true);
	expect(darkPage(white, root, { color: white, alpha: 0.3 })).toBe(false);
	expect(readableOpacity({ color: black, alpha: 1 }, black)).toBeUndefined();
	expect(readableOpacity({ color: white, alpha: 0.25 }, black)).toBeCloseTo(0.5);
});

it('distinguishes a real brightest fill from a conservative interpolation bound', () => {
	const red = [255, 0, 0] as const;
	const green = [0, 255, 0] as const;
	expect(brighter(red, green)).toBe(green);
	expect(brighter(green, red)).toBe(green);
	expect(channelCeiling(red, green)).toEqual([255, 255, 0]);
	expect(lightStop([160, 200, 255])).toBe(true);
	expect(lightStop([255, 159, 255])).toBe(false);
});

it('requires a varied opaque near-white grayscale tile', () => {
	const tile = (pixel: number[]) =>
		lightTile(new Uint8ClampedArray([255, 255, 255, 255, ...pixel]));
	expect(tile([240, 240, 240, 255])).toBe(true);
	for (const pixel of [
		[239, 239, 239, 255],
		[255, 255, 255, 255],
		[240, 241, 240, 255],
		[240, 240, 241, 255],
		[240, 240, 240, 254],
	])
		expect(tile(pixel)).toBe(false);
});

it.each([
	['fixed', false, true],
	['palette', true, true],
	['adaptive', true, false],
] as const)(
	'keeps the %s base independent of correction subscriptions',
	(colorStrategy, selectors, shared) => {
		for (const additionalCorrections of [false, true]) {
			const policy = renderingPolicy({ colorStrategy, additionalCorrections });
			expect(policy).toEqual({ selectors, shared, corrections: additionalCorrections });
		}
	}
);

it('tints neutral surfaces without lifting OLED black or changing chromatic surfaces', () => {
	const blue = [0, 0, 255] as const;
	const white = [255, 255, 255] as const;
	const oled = { ...defaults, oled: true };
	const palette = sharedColors(oled);
	expect(mapSurface(white, 'page', oled, blue)).toEqual([0, 0, 0]);
	expect(mapSurface(white, 'surface', oled, blue)).toEqual([34, 37, 53]);
	expect(mapSurface(blue, 'surface', defaults, blue)).toEqual(
		mapSurface(blue, 'surface', defaults)
	);
	expect(mapSurface(white, 'surface', oled)).toEqual(palette.surface);
	expect(mapSurface(white, 'surface', oled, undefined, true)).toEqual([48, 51, 59]);
});

it('only replaces ink that falls below contrast after compositing', () => {
	const white = [255, 255, 255] as const;
	const black = [0, 0, 0] as const;
	expect(correctedInk({ color: white, alpha: 1 }, black, defaults)).toBeUndefined();
	expect(correctedInk({ color: white, alpha: 0.1 }, black, defaults)?.alpha).toBeGreaterThan(0.1);
	expect(correctedInk({ color: black, alpha: 1 }, black, defaults)?.color).toEqual([
		232, 232, 232,
	]);
});
