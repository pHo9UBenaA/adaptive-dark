import { it, expect, vi } from 'vitest';

import { createSession } from '../../src/application/session';
import { defaults } from '../../src/domain/palette';
import { readSettings, sitePattern } from '../../src/domain/settings';

it('starts fresh profiles at fixed without corrections and preserves pre-strategy records', () => {
	const baseline = { colorStrategy: 'fixed', additionalCorrections: false };
	expect(readSettings(undefined)).toMatchObject(baseline);
	expect(readSettings({ mode: 'on' })).toMatchObject({
		colorStrategy: 'adaptive',
		additionalCorrections: true,
	});
	expect(
		readSettings({ mode: 'force', colorStrategy: 'invalid', additionalCorrections: 'true' })
	).toMatchObject(baseline);
	expect(readSettings({ mode: 'on', colorStrategy: 'palette' })).toMatchObject({
		...baseline,
		colorStrategy: 'palette',
	});
	expect(readSettings({ mode: 'on', additionalCorrections: true })).toMatchObject({
		...baseline,
		additionalCorrections: true,
	});
	for (const colorStrategy of ['fixed', 'palette', 'adaptive'])
		for (const additionalCorrections of [false, true]) {
			const saved = { ...defaults, mode: 'on', colorStrategy, additionalCorrections };
			expect(readSettings(saved)).toEqual(saved);
		}
});

it('confines permissions to HTTP hosts and clamps stored values', () => {
	expect(sitePattern('https://Example.org:444/path?q=1')).toBe('https://example.org/*');
	expect(sitePattern('chrome://settings')).toBeUndefined();
	expect(sitePattern('invalid')).toBeUndefined();
	expect(
		readSettings({
			mode: 'unknown',
			brightness: -1,
			saturation: Infinity,
			oled: 'false',
			contrast: 101,
			foo: 1,
		})
	).toEqual({
		...defaults,
		mode: 'system',
		colorStrategy: 'fixed',
		additionalCorrections: false,
		brightness: 75,
		contrast: 101,
	});
});

it('ignores a queued theme refresh after a newer permission check starts', async () => {
	const page = {
		dark: vi.fn(() => false),
		restore: vi.fn(),
		apply: vi.fn(),
		watchTheme: vi.fn<(refresh: () => void) => void>(),
	};
	const session = createSession(page);
	const settings = readSettings({ mode: 'on' });
	await session.update(async () => ({ granted: true, settings }), true, false);
	const refresh = page.watchTheme.mock.calls[0]?.[0];
	if (!refresh) throw new Error('Missing refresh');
	const update = session.update(async () => ({ granted: false, settings }), true, false);
	refresh();
	await update;
	refresh();
	expect(page.restore).toHaveBeenCalledTimes(2);
	expect(page.apply).toHaveBeenCalledOnce();
	expect(page.watchTheme).toHaveBeenCalledOnce();
});

it('discards stale permissions and restores on storage failure', async () => {
	const page = {
		dark: vi.fn(() => false),
		restore: vi.fn(),
		apply: vi.fn(),
		watchTheme: vi.fn(),
	};
	const session = createSession(page);
	const stale = Promise.withResolvers<{
		granted: boolean;
		settings: ReturnType<typeof readSettings>;
	}>();
	const first = session.update(() => stale.promise, true, false);
	const enabled = { granted: true, settings: readSettings({ mode: 'on' }) };
	await session.update(() => Promise.resolve({ ...enabled, granted: false }), true, false);
	stale.resolve(enabled);
	await first;
	expect(page.apply).not.toHaveBeenCalled();
	expect(page.watchTheme).not.toHaveBeenCalled();
	expect(page.dark).not.toHaveBeenCalled();
	await session.update(() => Promise.resolve(enabled), false, false);
	expect(page.apply).toHaveBeenCalledOnce();
	await expect(
		session.update(() => Promise.reject(new Error('denied')), true, false)
	).rejects.toThrow('denied');
	expect(page.restore).toHaveBeenCalledTimes(3);
	const failed = Promise.withResolvers<never>();
	const pending = session.update(() => failed.promise, true, false);
	await session.update(() => Promise.resolve(enabled), true, false);
	failed.reject(new Error('stale'));
	await expect(pending).rejects.toThrow('stale');
	expect(page.restore).toHaveBeenCalledTimes(4);
	expect(page.watchTheme).toHaveBeenCalledTimes(2);
	page.dark.mockClear().mockReturnValue(true);
	await session.update(
		() => Promise.resolve({ granted: true, settings: readSettings({ mode: 'force' }) }),
		false,
		false
	);
	expect(page.dark).not.toHaveBeenCalled();
	expect(page.apply).toHaveBeenCalledTimes(3);
	expect(page.watchTheme).toHaveBeenCalledTimes(2);
	expect(readSettings(null)).toEqual({
		...defaults,
		mode: 'system',
		colorStrategy: 'fixed',
		additionalCorrections: false,
	});
});
