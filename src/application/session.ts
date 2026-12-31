import { activationPolicy, shouldApply } from '../domain/access';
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
			const policy = activationPolicy(granted, settings.mode, systemDark, forcedColors);

			function refresh() {
				if (request !== generation) return;
				page.restore();
				const nativeDark = policy === 'detect' && page.dark();
				if (shouldApply(policy, nativeDark)) page.apply(settings);
				if (policy === 'detect') page.watchTheme(refresh, settings.colorStrategy);
			}

			refresh();
		},
	};
}
