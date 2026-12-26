import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'preact';
import '../../src/ui';
const original = location.href;
const show = () => window.dispatchEvent(new PageTransitionEvent('pageshow'));
afterEach(() => {
  history.replaceState(null, '', original);
  render(null, document.body);
  document.body.replaceChildren();
});
function fixture(url?: string, all = false) {
  const origins = new Set<string>(all ? ['http://*/*', 'https://*/*'] : []);
  const permissions = {
    contains: ({ origins: requested }: { origins: string[] }) =>
      requested.every((origin) => origins.has(origin)),
    request: ({ origins: requested }: { origins: string[] }) => {
      for (const origin of requested) origins.add(origin);
    },
    remove: ({ origins: requested }: { origins: string[] }) => {
      for (const origin of requested) origins.delete(origin);
    },
  };
  const local = {
    get: vi.fn().mockResolvedValue({ appearance: { mode: 'on' } }),
    set: vi.fn(),
    remove: vi.fn(),
  };
  const openOptionsPage = vi.fn();
  vi.stubGlobal('chrome', {
    permissions,
    storage: { local },
    tabs: { query: () => [{ url }] },
    i18n: { getMessage: (key: string) => key, getUILanguage: () => 'en' },
    runtime: { openOptionsPage },
  });
  history.replaceState(null, '', url === undefined ? '/options.html' : '/popup.html');
  return { origins, local, openOptionsPage };
}
function click(name: string) {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent === name);
  if (!button) throw new Error(`Missing button: ${name}`);
  button.click();
}
const status = (expected: string) =>
  vi.waitFor(() => expect(document.querySelector('[role=status]')?.textContent).toBe(expected));
it('requests and removes global access independently of form edits', async () => {
  const { origins, local } = fixture();
  show();
  await status('');
  click('all');
  await status('allowed');
  expect(origins.size).toBe(2);
  click('remove');
  await status('denied');
  expect(origins.size).toBe(0);
  const select = document.querySelector('select');
  const slider = document.querySelector('input');
  if (!select || !slider) throw new Error('Missing form');
  select.value = 'off';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(() => expect(select.value).toBe('off'));
  slider.value = '105';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  await status('');
  document.querySelector<HTMLInputElement>('input[type=checkbox]')?.click();
  await vi.waitFor(() => expect(document.querySelector('input:checked')).toBeTruthy());
  click('save');
  await status('saved');
  expect(local.set).toHaveBeenCalledWith({
    appearance: {
      brightness: 105,
      oled: true,
      mode: 'off',
      warmth: 0,
      saturation: 100,
      contrast: 100,
    },
  });
  local.remove.mockRejectedValueOnce(new Error('offline'));
  click('reset');
  await status('failed');
  click('reset');
  await status('saved');
});
it('requests only the active host and removes site overrides', async () => {
  const { origins, openOptionsPage, local } = fixture('https://example.org/articles');
  show();
  await status('');
  click('site');
  await status('allowed');
  expect([...origins]).toEqual(['https://example.org/*']);
  click('inherit');
  await status('saved');
  expect(local.remove).toHaveBeenCalledWith('https://example.org/*');
  click('settings');
  expect(openOptionsPage).toHaveBeenCalledOnce();
});
it.each([
  ['https://example.org/', 'broad'],
  ['chrome://settings', 'unsupported'],
])('explains restricted controls at %s', async (url, label) => {
  fixture(url, true);
  show();
  await vi.waitFor(() => expect(document.body.textContent).toContain(label));
});
it('reports inaccessible preferences', async () => {
  const { local } = fixture();
  local.get.mockRejectedValueOnce(new Error('storage'));
  show();
  await vi.waitFor(() => expect(document.body.textContent).toBe('failed'));
});
