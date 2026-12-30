import type { Tuning } from '../domain/palette';

export type Rendering = Tuning & { readonly additionalCorrections?: boolean };

export interface Page {
	dark(): boolean;
	apply(tuning: Rendering): void;
	restore(): void;
	watchTheme(refresh: () => void): void;
}
