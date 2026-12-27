import { loadSettings, globalKey } from './adapters/chrome/settings';
import { createPage } from './adapters/dom/page';
import { createSession } from './application/session';
import { sitePattern } from './domain/settings';

function start(key: string) {
	const page = createPage(document);
	const session = createSession(page);
	const dark = matchMedia('(prefers-color-scheme: dark)');
	const forced = matchMedia('(forced-colors: active)');

	const ready = new Promise<void>((resolve) => {
		const observer = new MutationObserver(checkBody);
		function checkBody() {
			if (!document.body) return;
			observer.disconnect();
			resolve();
		}
		observer.observe(document, { childList: true, subtree: true });
		checkBody();
	});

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
if (pattern) start(pattern);
