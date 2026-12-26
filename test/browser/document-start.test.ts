import { it, vi, expect } from 'vitest';

it('waits for a body before reading settings at document_start', async () => {
  const sendMessage = vi.fn().mockResolvedValue(false);
  const get = vi.fn().mockResolvedValue({});
  const onMessage = { addListener: vi.fn() };
  vi.stubGlobal('chrome', {
    runtime: { sendMessage, onMessage },
    storage: { local: { get }, onChanged: onMessage },
  });
  const body = document.body;
  body.remove();
  try {
    await import('../../src/content');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(sendMessage).not.toHaveBeenCalled();
  } finally {
    document.documentElement.append(body);
  }
  expect(document.body).toBe(body);
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await vi.waitFor(() => expect(get).toHaveBeenCalledOnce());
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(sendMessage).toHaveBeenCalledOnce();
});
