import { modes, type Mode } from './access';
import { defaults, type Tuning } from './palette';

export const colorStrategies = ['fixed', 'palette', 'adaptive'] as const;
export type ColorStrategy = (typeof colorStrategies)[number];

export type Settings = Tuning & { readonly mode: Mode };

export const sliders = ['brightness', 'contrast', 'saturation', 'warmth'] as const;
export const ranges = {
	brightness: [75, 125],
	contrast: [75, 125],
	saturation: [0, 150],
	warmth: [-100, 100],
} as const;

export function sitePattern(url: string) {
	const site = URL.parse(url);
	if (!site || !['http:', 'https:'].includes(site.protocol)) return undefined;
	return `${site.protocol}//${site.hostname}/*`;
}

export function readSettings(value: unknown): Settings {
	const data = value && typeof value === 'object' ? value : {};
	const tuning = { ...defaults };
	for (const key of sliders) {
		const [low, high] = ranges[key];
		const number: unknown = Reflect.get(data, key);
		if (typeof number === 'number' && Number.isFinite(number))
			tuning[key] = Math.max(low, Math.min(high, number));
	}

	return {
		...tuning,
		oled: 'oled' in data && data.oled === true,
		mode: modes.find((mode) => 'mode' in data && mode === data.mode) ?? 'system',
	};
}
