import { modes, type Mode } from './access';
import { defaults, type Tuning } from './palette';

export const colorStrategies = ['fixed', 'palette', 'adaptive'] as const;
export type ColorStrategy = (typeof colorStrategies)[number];

export type Settings = Tuning & {
	readonly mode: Mode;
	readonly colorStrategy: ColorStrategy;
	readonly additionalCorrections: boolean;
};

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

	const mode = modes.find((candidate) => 'mode' in data && data.mode === candidate);
	// Only old saved preferences, not first runs, should retain adaptive rendering.
	const legacy =
		mode !== undefined && !('colorStrategy' in data) && !('additionalCorrections' in data);
	const strategy = colorStrategies.find(
		(candidate) => 'colorStrategy' in data && data.colorStrategy === candidate
	);
	return {
		...tuning,
		colorStrategy: legacy ? 'adaptive' : (strategy ?? 'fixed'),
		additionalCorrections:
			legacy || ('additionalCorrections' in data && data.additionalCorrections === true),
		oled: 'oled' in data && data.oled === true,
		mode: mode ?? 'system',
	};
}
