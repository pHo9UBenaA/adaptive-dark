import { createSession } from './application/session';
import { sitePattern } from './domain/settings';
import { createPage } from './adapters/dom/page';
import { loadSettings, globalKey } from './adapters/chrome/settings';

function start(key: string) {
  const page = createPage(document);
  const session = createSession(page);
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const forced = matchMedia('(forced-colors: active)');
  async function load() {
    const granted = (await chrome.runtime.sendMessage('access')) === true;
    return { granted, settings: await loadSettings(key) };
  }
  function update() {
    if (!document.body) return;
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
  if (document.body) update();
  else document.addEventListener('DOMContentLoaded', update, { once: true });
}
const pattern = sitePattern(location.href);
if (pattern) start(pattern);
