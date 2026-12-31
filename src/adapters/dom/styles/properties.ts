import type { RGB } from '../../../domain/palette';

export function paintProperties(attribute: string) {
	const prefix = `--${attribute}`;
	return {
		attribute,
		authorInk: `${prefix}-color`,
		authorFill: `${prefix}-background-color`,
		inkProperty: `${prefix}-ink`,
		locked: `${prefix}-locked`,
	};
}

export type PaintContext = {
	readonly fixedPage: boolean;
	readonly properties: ReturnType<typeof paintProperties>;
	readonly backgrounds: ReadonlySet<string>;
	readonly inks: ReadonlySet<string>;
	readonly canvas: RGB;
	readonly accent: RGB | undefined;
};

export function registrations(
	{ locked, authorFill, inkProperty }: PaintContext['properties'],
	initialInk: string
) {
	// Ink inherits across a protected image, but the original fill and layer lock must not.
	return (
		`@property ${locked}{syntax:'*';inherits:false;initial-value:0}` +
		`@property ${authorFill}{syntax:'*';inherits:false;initial-value:transparent}` +
		`@property ${inkProperty}{syntax:'<color>';inherits:true;initial-value:${initialInk}}`
	);
}
