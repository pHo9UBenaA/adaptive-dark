export type RGB = readonly [number, number, number];
export type Role = 'page' | 'surface' | 'text' | 'border';

export const defaults = { brightness: 100, contrast: 100, saturation: 100, warmth: 0, oled: false };
export type Tuning = Readonly<typeof defaults>;

export function linear(channel: number) {
	const x = channel / 255;
	return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

export function encodeSRGB(x: number) {
	return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
}

function encode(x: number) {
	const value = encodeSRGB(x);
	return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

export function luminance([r, g, b]: RGB) {
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrast(first: RGB, second: RGB) {
	const a = luminance(first) + 0.05;
	const b = luminance(second) + 0.05;
	return Math.max(a, b) / Math.min(a, b);
}

// Scale both OKLab axes together to change OKLCH chroma without rotating hue.
function lab([red, green, blue]: RGB) {
	const r = linear(red),
		g = linear(green),
		b = linear(blue);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return {
		light: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	};
}

function rgb(light: number, a: number, b: number): RGB {
	const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
	];
}

export function meetsContrast(ratio: number, role: 'text' | 'border') {
	return ratio >= (role === 'text' ? 4.5 : 3);
}

const backgrounds = {
	page: lab([23, 24, 28]),
	surface: lab([35, 38, 47]),
};

export function colorTransform(role: Role, tuning: Tuning) {
	const brightness = (tuning.brightness - 100) / 500;
	const scale = tuning.saturation / 100;
	const warm = tuning.warmth / 2500;
	if (role === 'page' || role === 'surface') {
		const base = backgrounds[role];
		const slope = 0.14;
		return {
			level: base.light + brightness + slope,
			slope,
			scale: scale * 0.72,
			offsetA: base.a * scale,
			offsetB: base.b * scale + warm,
		};
	}
	const base = role === 'text' ? 0.93 : 0.63;
	return {
		level: base + (tuning.contrast - 100) / 400 + brightness,
		slope: 0.23,
		scale,
		offsetA: 0,
		offsetB: warm,
	};
}

export function recolor(source: RGB, role: Role, background: RGB, tuning: Tuning): RGB {
	if (role === 'page' && tuning.oled) return [0, 0, 0];

	const { light, a, b } = lab(source);
	const { level, slope, scale, offsetA, offsetB } = colorTransform(role, tuning);
	const start = level - light * slope;
	const mappedA = a * scale + offsetA;
	const mappedB = b * scale + offsetB;
	if (role === 'page' || role === 'surface') return rgb(start, mappedA, mappedB);
	for (let level = start; level < 1; level += 0.025) {
		const color = rgb(level, mappedA, mappedB);
		if (meetsContrast(contrast(color, background), role)) return color;
	}

	const white: RGB = [255, 255, 255];
	return meetsContrast(contrast(white, background), role) ? white : [0, 0, 0];
}
