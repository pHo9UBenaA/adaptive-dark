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
			const { granted, settings } = snapshot;

			function refresh() {
				if (request !== generation) return;
				page.restore();
				if (!shouldApply(granted, settings.mode, systemDark, false, forcedColors)) return;
				const detectTheme = settings.mode !== 'force';
				const nativeDark = detectTheme && page.dark();
				if (shouldApply(granted, settings.mode, systemDark, nativeDark, forcedColors))
					page.apply(settings);
				if (detectTheme) page.watchTheme(refresh, settings.colorStrategy);
			}

			refresh();
		},
	};
}
