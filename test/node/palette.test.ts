import fc from 'fast-check';
import { expect, it } from 'vitest';
import { contrast, defaults, recolor, type RGB } from '../../src/domain/palette';

const white: RGB = [255, 255, 255];
const black: RGB = [0, 0, 0];
const channel = fc.integer({ min: 0, max: 255 });
it('keeps text legible on dark surfaces for arbitrary sRGB input', () => {
  fc.assert(
    fc.property(
      fc.tuple(channel, channel, channel),
      fc.tuple(channel, channel, channel),
      (text, bg) => {
        const surface = recolor(bg, 'surface', black, defaults);
        const foreground = recolor(text, 'text', surface, defaults);
        expect(contrast(surface, foreground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(surface, foreground)).toBe(contrast(foreground, surface));
        expect(contrast(surface, white)).toBeGreaterThanOrEqual(4.5);
        for (const value of [...surface, ...foreground])
          expect(Number.isInteger(value) && value >= 0 && value <= 255).toBe(true);
      }
    )
  );
});
it('preserves brand hue and elevation while allowing true black', () => {
  expect(contrast(black, white)).toBe(21);
  expect(recolor(black, 'text', white, defaults)).toEqual(black);
  expect(recolor(white, 'text', [118, 118, 118], defaults)).toEqual(white);
  const page = recolor(white, 'page', black, defaults);
  const card = recolor(white, 'surface', page, defaults);
  expect(card[0]).toBeGreaterThan(page[0]);
  expect(recolor(white, 'page', black, { ...defaults, oled: true })).toEqual(black);
  const [red, green, blue] = recolor([37, 99, 235], 'text', page, defaults);
  expect(blue).toBeGreaterThan(green);
  expect(green).toBeGreaterThan(red);
  expect(contrast(page, recolor([30, 30, 30], 'border', page, defaults))).toBeGreaterThanOrEqual(3);
});
