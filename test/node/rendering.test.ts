import { expect, it } from 'vitest';

import { defaults } from '../../src/domain/palette';
import {
	renderingPolicy,
	sharedColors,
	mapSurface,
	correctedInk,
} from '../../src/domain/rendering';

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
	expect(mapSurface(white, 'surface', oled, blue)).toEqual([28, 28, 36]);
	expect(mapSurface(blue, 'surface', defaults, blue)).toEqual(
		mapSurface(blue, 'surface', defaults)
	);
	expect(mapSurface(white, 'surface', oled)).toEqual(palette.surface);
	expect(mapSurface(white, 'surface', oled, undefined, true)).toEqual([43, 43, 43]);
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
