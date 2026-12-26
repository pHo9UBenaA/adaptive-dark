import { readSettings } from '../../domain/settings';
export const globalKey = 'appearance';
export const allSites = ['http://*/*', 'https://*/*'];
export async function loadSettings(key: string) {
  const values = await chrome.storage.local.get([globalKey, key]);
  return readSettings(values[key] ?? values[globalKey]);
}
