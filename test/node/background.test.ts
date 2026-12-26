import { it, vi, expect } from 'vitest';
function signal<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => void>();
  return {
    addListener: (handler: (...args: Args) => void) => listeners.add(handler),
    emit: (...args: Args) => {
      for (const listener of listeners) listener(...args);
    },
  };
}
it('registers only granted hosts and recovers after a scripting failure', async () => {
  const onInstalled = signal<[{ reason: string }]>();
  const onStartup = signal<[]>();
  const onAdded = signal<[]>();
  const onRemoved = signal<[]>();
  const onMessage = signal<[string, { url?: string }, (value: boolean) => void]>();
  const getAll = vi.fn<() => Promise<{ origins?: string[] }>>().mockResolvedValue({});
  const contains = vi.fn().mockResolvedValue(true);
  const openOptionsPage = vi.fn();
  const tabs = {
    query: vi.fn().mockResolvedValue([{ id: 8 }, {}]),
    sendMessage: vi.fn().mockRejectedValue(new Error('closed')),
  };
  const scripting = {
    getRegisteredContentScripts: vi.fn().mockResolvedValue([]),
    registerContentScripts: vi.fn(),
    updateContentScripts: vi.fn(),
    unregisterContentScripts: vi.fn(),
  };
  vi.stubGlobal('chrome', {
    runtime: { onInstalled, onStartup, onMessage, openOptionsPage },
    permissions: { onAdded, onRemoved, getAll, contains },
    tabs,
    scripting,
  });
  await import('../../src/background');
  onInstalled.emit({ reason: 'install' });
  await vi.waitFor(() => expect(tabs.sendMessage).toHaveBeenCalledWith(8, 'accessChanged'));
  expect(openOptionsPage).toHaveBeenCalledOnce();
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  getAll.mockRejectedValueOnce(new Error('offline'));
  onStartup.emit();
  await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
  getAll.mockResolvedValue({ origins: ['file:///*', 'https://example.org/*'] });
  onAdded.emit();
  await vi.waitFor(() =>
    expect(scripting.registerContentScripts).toHaveBeenCalledWith([
      expect.objectContaining({
        matches: ['https://example.org/*'],
        runAt: 'document_start',
        js: ['content.js'],
      }),
    ])
  );
  scripting.getRegisteredContentScripts.mockResolvedValue([{}]);
  onInstalled.emit({ reason: 'update' });
  await vi.waitFor(() => expect(scripting.updateContentScripts).toHaveBeenCalledOnce());
  expect(openOptionsPage).toHaveBeenCalledOnce();
  getAll.mockResolvedValue({ origins: [] });
  onRemoved.emit();
  await vi.waitFor(() =>
    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({ ids: ['adaptive-dark'] })
  );
  const reply = vi.fn();
  onMessage.emit('access', {}, reply);
  onMessage.emit('ignore', { url: 'http://test.org/' }, reply);
  expect(contains).not.toHaveBeenCalled();
  onMessage.emit('access', { url: 'https://example.org/a' }, reply);
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(true));
  contains.mockRejectedValueOnce(new Error('removed'));
  onMessage.emit('access', { url: 'https://example.org/a' }, reply);
  await vi.waitFor(() => expect(reply).toHaveBeenLastCalledWith(false));
});
