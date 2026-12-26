import { sitePattern } from './domain/settings';

const id = 'adaptive-dark';
async function syncAccess() {
  const { origins = [] } = await chrome.permissions.getAll();
  const matches = origins.filter((origin) => /^https?:\/\//.test(origin));
  const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  const script: chrome.scripting.RegisteredContentScript = {
    id,
    matches,
    js: ['content.js'],
    runAt: 'document_start',
  };
  if (matches.length === 0) {
    if (scripts.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
  } else if (scripts.length) await chrome.scripting.updateContentScripts([script]);
  else await chrome.scripting.registerContentScripts([script]);
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(
    tabs.flatMap((tab) =>
      tab.id === undefined ? [] : [chrome.tabs.sendMessage(tab.id, 'accessChanged')]
    )
  );
}
let pending = Promise.resolve();
function reconcile() {
  pending = pending
    .then(syncAccess)
    .catch((error: unknown) => console.error('Could not update site access', error));
}
chrome.permissions.onAdded.addListener(reconcile);
chrome.permissions.onRemoved.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);
chrome.runtime.onInstalled.addListener(({ reason }) => {
  reconcile();
  if (reason === 'install') void chrome.runtime.openOptionsPage();
});
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  const origin = sitePattern(sender.url ?? '');
  if (message !== 'access' || !origin) return false;
  void chrome.permissions.contains({ origins: [origin] }).then(reply, () => reply(false));
  return true;
});
