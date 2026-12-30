import type { Tuning } from '../domain/palette';
import type { ColorStrategy } from '../domain/settings';
export type Rendering = Tuning & {
	readonly additionalCorrections?: boolean;
	readonly colorStrategy?: ColorStrategy;
};

export interface Page {
	dark(): boolean;
	apply(tuning: Rendering): void;
	restore(): void;
	watchTheme(refresh: () => void, strategy?: ColorStrategy): void;
}
