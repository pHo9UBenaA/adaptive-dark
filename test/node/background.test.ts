import { it, vi, expect } from 'vitest';
function signal<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => unknown>();
  return {
    addListener: (handler: (...args: Args) => void) => listeners.add(handler),
    emit: (...args: Args) => {
      return [...listeners].map((listener) => listener(...args));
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
  expect(scripting.getRegisteredContentScripts).toHaveBeenCalledWith({ ids: ['adaptive-dark'] });
  expect(scripting.unregisterContentScripts).not.toHaveBeenCalled();
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  getAll.mockRejectedValueOnce(new Error('offline'));
  onStartup.emit();
  await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
  const hosts = ['https://example.org/*', 'http://example.org/*'];
  getAll.mockResolvedValue({ origins: ['file:///*', 'otherhttps://bad/*', ...hosts] });
  const register = Promise.withResolvers<void>();
  scripting.registerContentScripts.mockReturnValueOnce(register.promise);
  onAdded.emit();
  await vi.waitFor(() =>
    expect(scripting.registerContentScripts).toHaveBeenCalledWith([
      expect.objectContaining({
        matches: hosts,
        runAt: 'document_start',
        js: ['content.js'],
      }),
    ])
  );
  expect(tabs.query).toHaveBeenCalledOnce();
  register.resolve();
  scripting.getRegisteredContentScripts.mockResolvedValue([{}]);
  const update = Promise.withResolvers<void>();
  scripting.updateContentScripts.mockReturnValueOnce(update.promise);
  onInstalled.emit({ reason: 'update' });
  await vi.waitFor(() => expect(scripting.updateContentScripts).toHaveBeenCalledOnce());
  expect(openOptionsPage).toHaveBeenCalledOnce();
  expect(scripting.updateContentScripts).toHaveBeenCalledWith([
    { id: 'adaptive-dark', matches: hosts, js: ['content.js'], runAt: 'document_start' },
  ]);
  expect(tabs.query).toHaveBeenCalledTimes(2);
  update.resolve();
  const remove = Promise.withResolvers<void>();
  scripting.unregisterContentScripts.mockReturnValueOnce(remove.promise);
  getAll.mockResolvedValue({ origins: [] });
  onRemoved.emit();
  await vi.waitFor(() =>
    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({ ids: ['adaptive-dark'] })
  );
  expect(tabs.query).toHaveBeenCalledTimes(3);
  remove.resolve();
  const reply = vi.fn();
  expect(onMessage.emit('access', {}, reply)).toEqual([false]);
  onMessage.emit('ignore', { url: 'http://test.org/' }, reply);
  expect(contains).not.toHaveBeenCalled();
  expect(onMessage.emit('access', { url: 'https://example.org/a' }, reply)).toEqual([true]);
  expect(contains).toHaveBeenCalledWith({ origins: ['https://example.org/*'] });
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(true));
  contains.mockRejectedValueOnce(new Error('removed'));
  onMessage.emit('access', { url: 'https://example.org/a' }, reply);
  await vi.waitFor(() => expect(reply).toHaveBeenLastCalledWith(false));
});
