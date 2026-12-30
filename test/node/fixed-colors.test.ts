import { expect, it } from 'vitest';

import { contrast, defaults, luminance } from '../../src/domain/palette';
import { fixedColors } from '../../src/domain/rendering';
import { ranges } from '../../src/domain/settings';

it('separates layers, interaction states and readable ink across tuning extremes', () => {
	for (const brightness of ranges.brightness)
		for (const contrastSetting of ranges.contrast)
			for (const warmth of ranges.warmth)
				for (const saturation of ranges.saturation)
					for (const oled of [true, false]) {
						const colors = fixedColors({
							brightness,
							contrast: contrastSetting,
							warmth,
							saturation,
							oled,
						});
						const layers = [
							colors.page,
							colors.surface,
							colors.container,
							colors.navigation,
							colors.raised,
							colors.control,
							colors.hover,
							colors.active,
						];
						const levels = layers.map(luminance);
						expect(levels).toEqual(levels.toSorted((a, b) => a - b));
						expect(new Set(levels).size).toBe(levels.length);
						for (const background of [...layers, colors.selected]) {
							for (const ink of [colors.text, colors.link, colors.muted])
								expect(contrast(ink, background)).toBeGreaterThanOrEqual(4.5);
							expect(contrast(colors.border, background)).toBeGreaterThanOrEqual(3);
						}
					}
});

it('keeps the page, text and selection distinct even without chroma', () => {
	const colors = fixedColors({ ...defaults, oled: true, saturation: 0 });
	expect(colors.page).toEqual([0, 0, 0]);
	expect(colors.text).not.toEqual(colors.muted);
	expect(colors.selected).not.toEqual(colors.hover);
	expect(colors.selected).not.toEqual(colors.control);
});
