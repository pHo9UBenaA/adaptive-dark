import { expect, it } from 'vitest';
import { accent, blend } from '../../src/domain/theme';
import type { RGB } from '../../src/domain/palette';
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
it('composites an overlay against the actual backing surface', () => {
  expect(blend(white, [0, 0, 0], 0.5)).toEqual([128, 128, 128]);
  expect(blend(brand, warning, 1)).toEqual(brand);
  expect(blend(brand, warning, 0)).toEqual(warning);
});
