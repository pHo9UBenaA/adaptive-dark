import * as fc from 'fast-check';
import { expect, it } from 'vitest';

import { contrast, defaults, recolor, type RGB } from '../../src/domain/palette';
import { accent, blend, textOpacity } from '../../src/domain/theme';

const brand: RGB = [40, 100, 240];
const warning: RGB = [240, 120, 40];
const white: RGB = [255, 255, 255];

it('requires repeated chromatic evidence and avoids tie-breaking by DOM order', () => {
	expect(accent([white, white, white, brand])).toBeUndefined();
	expect(accent([brand, brand, warning, warning])).toBeUndefined();
	const samples = [white, white, white, brand, brand, warning];
	expect(accent(samples)).toEqual(brand);
	expect(accent(samples.toReversed())).toEqual(brand);
});

it('retains invisible text and raises only insufficient composited opacity', async () => {
	const black: RGB = [0, 0, 0];
	expect(textOpacity(white, black, 0)).toBe(0);
	expect(textOpacity(white, black, 0.25)).toBeCloseTo(0.5);
	expect(textOpacity([117, 117, 117], black, 0.99)).toBe(1);
	const channel = fc.integer({ min: 0, max: 255 });
	const rgb = fc.tuple(channel, channel, channel);
	await fc.assert(
		fc.property(rgb, rgb, fc.integer({ min: 1, max: 100 }), (ink, surface, percent) => {
			const background = recolor(surface, 'surface', black, defaults);
			const text = recolor(ink, 'text', background, defaults);
			const alpha = percent / 100;
			const result = textOpacity(text, background, alpha);
			expect(result).toBeGreaterThanOrEqual(alpha);
			expect(result).toBeLessThanOrEqual(1);
			expect(contrast(blend(text, background, result), background)).toBeGreaterThanOrEqual(
				4.5
			);
			if (contrast(blend(text, background, alpha), background) >= 4.5)
				expect(result).toBe(alpha);
		})
	);
});

it('composites an overlay against the actual backing surface', () => {
	expect(blend(white, [0, 0, 0], 0.5)).toEqual([128, 128, 128]);
	expect(blend(brand, warning, 1)).toEqual(brand);
	expect(blend(brand, warning, 0)).toEqual(warning);
});
