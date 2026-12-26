import type { Tuning } from '../domain/palette';
export interface Page {
  dark(): boolean;
  apply(tuning: Tuning): void;
  restore(): void;
  watchTheme(refresh: () => void): void;
}
