import { it, expect, vi } from 'vitest';
it('responds to settings, access loss and restored tabs', async () => {
  let change: (changes: Record<string, unknown>, area: string) => void = () => {
    throw new Error('Missing listener');
  };
  let message: (name: string) => void = () => {
    throw new Error('Missing listener');
  };
  const sendMessage = vi.fn().mockResolvedValue(true);
  const get = vi.fn().mockResolvedValue({ appearance: { mode: 'on' } });
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage,
      onMessage: {
        addListener: (listener: typeof message) => {
          message = listener;
        },
      },
    },
    storage: {
      local: { get },
      onChanged: {
        addListener: (listener: typeof change) => {
          change = listener;
        },
      },
    },
  });
  const background = () => getComputedStyle(document.documentElement).backgroundColor;
  const before = background();
  await import('../../src/content');
  await vi.waitFor(() => expect(background()).not.toBe(before));
  change({ other: {} }, 'local');
  message('other');
  window.dispatchEvent(new PageTransitionEvent('pageshow'));
  expect(get).toHaveBeenCalledOnce();
  sendMessage.mockResolvedValue(false);
  message('accessChanged');
  await vi.waitFor(() => expect(background()).toBe(before));
  sendMessage.mockResolvedValue(true);
  change({ appearance: {} }, 'local');
  await vi.waitFor(() => expect(background()).not.toBe(before));
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  get.mockRejectedValueOnce(new Error('unavailable'));
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  await vi.waitFor(() => expect(warning).toHaveBeenCalledOnce());
  expect(background()).toBe(before);
});
