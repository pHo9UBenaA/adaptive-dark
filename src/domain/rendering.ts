import { contrast, luminance, meetsContrast, recolor, type RGB, type Tuning } from './palette';
import type { ColorStrategy } from './settings';
import { blend, textOpacity } from './theme';

export type RenderingOptions = {
	readonly colorStrategy?: ColorStrategy | undefined;
	readonly additionalCorrections?: boolean;
};

const bases = {
	fixed: { selectors: false, shared: true },
	palette: { selectors: true, shared: true },
	adaptive: { selectors: true, shared: false },
} satisfies Record<ColorStrategy, { selectors: boolean; shared: boolean }>;

export function renderingPolicy({
	colorStrategy = 'adaptive',
	additionalCorrections = true,
}: RenderingOptions) {
	return { ...bases[colorStrategy], corrections: additionalCorrections };
}
export type RenderingPolicy = Readonly<ReturnType<typeof renderingPolicy>>;

export const black: RGB = [0, 0, 0];
export const white: RGB = [255, 255, 255];

export function sharedColors(tuning: Tuning) {
	const selected = recolor([50, 100, 180], 'surface', black, tuning);
	return {
		page: recolor(white, 'page', black, tuning),
		surface: recolor(white, 'surface', black, tuning),
		control: recolor([130, 130, 130], 'surface', black, tuning),
		raised: recolor([50, 50, 50], 'surface', black, tuning),
		selected,
		text: recolor(black, 'text', selected, tuning),
		link: recolor([30, 85, 150], 'text', selected, tuning),
		border: recolor(black, 'border', selected, tuning),
	};
}

export function fixedColors(tuning: Tuning) {
	const surface = recolor(white, 'surface', black, tuning);
	const active = blend(white, surface, 0.18);
	const selected = blend(white, recolor([50, 100, 180], 'surface', black, tuning), 0.07);
	// A transparent descendant may inherit ink over any of these states.
	const brightest = luminance(selected) > luminance(active) ? selected : active;
	return {
		page: recolor(white, 'page', black, tuning),
		surface,
		container: blend(white, surface, 0.025),
		navigation: blend(white, surface, 0.045),
		raised: blend(white, surface, 0.065),
		control: blend(white, surface, 0.085),
		hover: blend(white, surface, 0.13),
		active,
		selected,
		text: recolor(black, 'text', brightest, tuning),
		muted: recolor(white, 'text', brightest, tuning),
		link: recolor([30, 85, 150], 'text', brightest, tuning),
		border: recolor(black, 'border', brightest, tuning),
	};
}

export function mapSurface(
	source: RGB,
	role: 'page' | 'surface',
	tuning: Tuning,
	accent?: RGB,
	elevated = false
) {
	const mapped = recolor(source, role, black, tuning);
	if (role === 'page' && tuning.oled) return mapped;
	const surface = elevated ? blend(white, mapped, 0.06) : mapped;
	if (!accent || Math.max(...source) - Math.min(...source) >= 12) return surface;
	return blend(accent, surface, (0.03 * tuning.saturation) / 100);
}

export function correctedInk(text: { color: RGB; alpha: number }, background: RGB, tuning: Tuning) {
	const displayed = blend(text.color, background, text.alpha);
	if (meetsContrast(contrast(displayed, background), 'text')) return;
	const color = recolor(text.color, 'text', background, tuning);
	return { color, alpha: textOpacity(color, background, text.alpha) };
}
