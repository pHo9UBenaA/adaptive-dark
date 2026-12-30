import type { Tuning } from '../domain/palette';
import type { RenderingOptions } from '../domain/rendering';
import type { ColorStrategy } from '../domain/settings';
export type Rendering = Tuning & RenderingOptions;

export interface Page {
	dark(): boolean;
	apply(tuning: Rendering): void;
	restore(): void;
	watchTheme(refresh: () => void, strategy?: ColorStrategy): void;
}
