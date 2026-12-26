import { expect, it } from 'vitest';
import { modes, shouldApply } from '../../src/domain/access';
import { readSettings } from '../../src/domain/settings';
import { recolor, encodeSRGB, linear, meetsContrast, type RGB } from '../../src/domain/palette';

it('uses the linear segment at the sRGB breakpoints and inclusive WCAG thresholds', () => {
  expect(linear(0.04045 * 255)).toBe(0.04045 / 12.92);
  expect(encodeSRGB(0.0031308)).toBe(0.0031308 * 12.92);
  expect(encodeSRGB(0.25)).toBeCloseTo(0.53709873, 7);
  expect(meetsContrast(4.5, 'text')).toBe(true);
  expect(meetsContrast(4.49, 'text')).toBe(false);
  expect(meetsContrast(3, 'border')).toBe(true);
  expect(meetsContrast(2.99, 'border')).toBe(false);
});
it('retains all choices and honors off even on a dark OS', () => {
  expect(modes).toEqual(['system', 'on', 'off', 'force']);
  expect(shouldApply(true, 'off', true, false, false)).toBe(false);
});
it('uses the neutral fallback once requested lightness reaches the gamut ceiling', () => {
  const settings = readSettings({ brightness: 120, contrast: 112, warmth: 100 });
  expect(recolor([0, 0, 0], 'text', [20, 20, 20], settings)).toEqual([255, 255, 255]);
});
const tuning = readSettings({
  brightness: 115,
  contrast: 85,
  saturation: 75,
  warmth: 35,
  oled: true,
});
const swatches: readonly [RGB, RGB, RGB, RGB][] = [
  [
    [155, 68, 130],
    [79, 36, 57],
    [239, 164, 203],
    [156, 89, 125],
  ],
  [
    [44, 86, 134],
    [40, 57, 73],
    [169, 200, 231],
    [80, 108, 136],
  ],
  [
    [120, 164, 150],
    [36, 52, 38],
    [158, 187, 167],
    [85, 111, 93],
  ],
  [
    [25, 25, 25],
    [67, 64, 56],
    [217, 213, 203],
    [123, 120, 111],
  ],
  [
    [80, 23, 40],
    [84, 50, 49],
    [248, 189, 190],
    [150, 98, 100],
  ],
];
it.each(swatches)(
  'preserves the tuned RGB palette for %j on a dark card',
  (source, surface, text, border) => {
    const background: RGB = [30, 30, 30];
    expect(recolor(source, 'page', background, tuning)).toEqual([0, 0, 0]);
    expect(recolor(source, 'surface', background, tuning)).toEqual(surface);
    expect(recolor(source, 'text', background, tuning)).toEqual(text);
    expect(recolor(source, 'border', background, tuning)).toEqual(border);
  }
);
