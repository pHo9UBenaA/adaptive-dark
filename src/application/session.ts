import { shouldApply } from '../domain/access';
import type { Settings } from '../domain/settings';
import type { Page } from '../ports/page';

type Load = () => Promise<{ granted: boolean; settings: Settings }>;
export function createSession(page: Page) {
  let generation = 0;
  return {
    async update(load: Load, systemDark: boolean, forcedColors: boolean) {
      const request = ++generation;
      let snapshot;
      try {
        snapshot = await load();
      } catch (error) {
        if (request === generation) page.restore();
        throw error;
      }
      if (request !== generation) return;
      page.restore();
      const { granted, settings } = snapshot;
      if (shouldApply(granted, settings.mode, systemDark, granted && page.dark(), forcedColors))
        page.apply(settings);
    },
  };
}
