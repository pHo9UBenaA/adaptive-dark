import { it, expect, vi } from 'vitest';

it('responds to settings, access loss and restored tabs', async () => {
	vi.stubGlobal('parent', window);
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
	const media = new Map<string, MediaQueryList>();
	const nativeMatchMedia = window.matchMedia.bind(window);
	vi.stubGlobal('matchMedia', (query: string) => {
		const result = nativeMatchMedia(query);
		media.set(query, result);
		return result;
	});
	const background = () => getComputedStyle(document.documentElement).backgroundColor;
	const before = background();
	const first = Promise.withResolvers<boolean>();
	sendMessage.mockReturnValueOnce(first.promise);
	const body = document.body;
	body.remove();
	try {
		await import('../../src/content');
		expect(sendMessage).toHaveBeenCalledOnce();
		expect(get).toHaveBeenCalledOnce();
		message('accessChanged');
		await Promise.resolve();
		expect(background()).toBe(before);
	} finally {
		document.documentElement.append(body);
	}
	await vi.waitFor(() => expect(background()).not.toBe(before));
	first.resolve(false);
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(background()).not.toBe(before);
	expect(sendMessage).toHaveBeenCalledWith('access');
	const key = `${location.protocol}//${location.hostname}/*`;
	expect(get).toHaveBeenCalledWith(['appearance', key]);
	change({ other: {} }, 'local');
	change({ appearance: {} }, 'sync');
	message('other');
	window.dispatchEvent(new PageTransitionEvent('pageshow'));
	expect(sendMessage).toHaveBeenCalledTimes(2);
	for (const query of ['(prefers-color-scheme: dark)', '(forced-colors: active)']) {
		media.get(query)?.dispatchEvent(new Event('change'));
	}
	change({ [key]: {} }, 'local');
	expect(sendMessage).toHaveBeenCalledTimes(5);
	await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(5));
	sendMessage.mockResolvedValue(false);
	message('accessChanged');
	await vi.waitFor(() => expect(background()).toBe(before));
	sendMessage.mockResolvedValue(true);
	change({ appearance: {} }, 'local');
	await vi.waitFor(() => expect(background()).not.toBe(before));
	document.body.style.backgroundColor = 'black';
	await vi.waitFor(() => expect(background()).toBe(before));
	document.body.style.removeProperty('background-color');
	await vi.waitFor(() => expect(background()).not.toBe(before));
	const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	get.mockRejectedValueOnce(new Error('unavailable'));
	window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
	await vi.waitFor(() => expect(warning).toHaveBeenCalledOnce());
	expect(background()).toBe(before);
});
