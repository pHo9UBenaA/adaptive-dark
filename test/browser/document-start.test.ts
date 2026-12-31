import { it, vi, expect } from 'vitest';

it('starts reads before parsing finishes but never paints a denied document', async () => {
	vi.stubGlobal('parent', window);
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
		expect(sendMessage).toHaveBeenCalledTimes(2);
		expect(get).toHaveBeenCalledTimes(2);
	} finally {
		document.documentElement.append(body);
	}
	const original = [...document.adoptedStyleSheets];
	document.dispatchEvent(new Event('DOMContentLoaded'));
	await new Promise((resolve) => requestAnimationFrame(resolve));
	expect(document.adoptedStyleSheets).toEqual(original);
	expect(sendMessage).toHaveBeenCalledTimes(2);
});
