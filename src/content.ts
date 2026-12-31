import { loadSettings, globalKey } from './adapters/chrome/settings';
import { bodyReady, followParent, framePage } from './adapters/dom/frames';
import { createSession } from './application/session';
import { sitePattern } from './domain/settings';

function start(key: string) {
	const page = framePage(window);
	const session = createSession(page);
	const dark = matchMedia('(prefers-color-scheme: dark)');
	const forced = matchMedia('(forced-colors: active)');

	const ready = bodyReady(document);

	async function load() {
		const permission: Promise<unknown> = chrome.runtime.sendMessage('access');
		const [access, settings] = await Promise.all([permission, loadSettings(key), ready]);
		return { granted: access === true, settings };
	}

	function update() {
		void session
			.update(load, dark.matches, forced.matches)
			.catch((error: unknown) => console.warn('Could not apply Adaptive Dark', error));
	}

	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && (key in changes || globalKey in changes)) update();
	});
	chrome.runtime.onMessage.addListener((message: unknown) => {
		if (message === 'accessChanged') update();
	});
	dark.addEventListener('change', update);
	forced.addEventListener('change', update);
	window.addEventListener('pageshow', (event) => {
		if (event.persisted) update();
	});

	update();
}

const pattern = sitePattern(location.href);
if (pattern) {
	if (window.parent === window) start(pattern);
	else void followParent(window);
}
