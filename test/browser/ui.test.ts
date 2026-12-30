import { render } from 'preact';
import { afterEach, expect, it, vi } from 'vitest';

import { defaults } from '../../src/domain/palette';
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
		request: async ({ origins: requested }: { origins: string[] }) => {
			await Promise.resolve();
			for (const origin of requested) origins.add(origin);
		},
		remove: async ({ origins: requested }: { origins: string[] }) => {
			await Promise.resolve();
			for (const origin of requested) origins.delete(origin);
		},
	};
	const local = {
		get: vi.fn().mockResolvedValue({ appearance: { mode: 'on' } }),
		set: vi.fn(),
		remove: vi.fn(),
	};
	const openOptionsPage = vi.fn();
	const query = vi.fn(() => [{ url }]);
	vi.stubGlobal('chrome', {
		permissions,
		storage: { local },
		tabs: { query },
		i18n: { getMessage: (key: string) => key, getUILanguage: () => 'en' },
		runtime: { openOptionsPage },
	});
	history.replaceState(null, '', url === undefined ? '/options.html' : '/popup.html');
	return { origins, local, openOptionsPage, query };
}

function click(name: string) {
	const button = [...document.querySelectorAll('button')].find(
		(item) => item.textContent === name
	);
	if (!button) throw new Error(`Missing button: ${name}`);
	button.click();
}

const status = (expected: string) =>
	vi.waitFor(() => expect(document.querySelector('[role=status]')?.textContent).toBe(expected));

it('requests and removes global access independently of form edits', async () => {
	const { origins, local, query } = fixture();
	show();
	await status('');
	expect(query).not.toHaveBeenCalled();
	expect(document.querySelector('summary')?.textContent).toBe('individual');
	expect(document.querySelector('details')?.textContent).toContain('steps');
	expect(document.querySelector('h2')?.textContent).toBe('access');
	expect(document.querySelector('p')?.textContent).toBe('intro');
	expect(document.querySelector('fieldset')?.getAttribute('aria-label')).toBe('mode');
	expect(document.querySelector('label')?.textContent).toMatch(/^mode/);
	expect(document.querySelector('.check')?.textContent).toBe('oled');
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
	const pending = Promise.withResolvers<void>();
	local.set.mockReturnValueOnce(pending.promise);
	click('save');
	await vi.waitFor(() => expect(document.querySelector('fieldset')?.disabled).toBe(true));
	expect(document.querySelector('[role=status]')?.textContent).toBe('');
	pending.resolve();
	await status('saved');
	expect(local.set).toHaveBeenCalledWith({
		appearance: {
			brightness: 105,
			oled: true,
			mode: 'off',
			colorStrategy: 'adaptive',
			additionalCorrections: true,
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
	expect(select.value).toBe('on');
	expect(slider.value).toBe('100');
});

it.each([undefined, 'https://example.org/'])(
	'saves the strategy and corrections independently at %s',
	async (url) => {
		const { local } = fixture(url);
		local.get.mockResolvedValueOnce({});
		show();
		await status('');
		const strategy = document.querySelector<HTMLSelectElement>('select[name=colorStrategy]');
		const corrections = document.querySelector<HTMLInputElement>(
			'input[name=additionalCorrections]'
		);
		if (!strategy || !corrections) throw new Error('Missing palette controls');
		expect(strategy.value).toBe('fixed');
		expect(corrections.checked).toBe(false);
		expect([...strategy.options].map((option) => option.value)).toEqual([
			'fixed',
			'palette',
			'adaptive',
		]);
		expect(corrections.getAttribute('aria-describedby')).toBe('correction-cost');
		expect(document.getElementById('correction-cost')?.textContent).toBe('correctionCost');
		strategy.value = 'palette';
		strategy.dispatchEvent(new Event('change', { bubbles: true }));
		await Promise.resolve();
		corrections.click();
		await Promise.resolve();
		click('save');
		await status('saved');
		expect(local.set).toHaveBeenCalledWith({
			[url ? 'https://example.org/*' : 'appearance']: {
				...defaults,
				mode: 'system',
				colorStrategy: 'palette',
				additionalCorrections: true,
			},
		});
		click(url ? 'inherit' : 'reset');
		await vi.waitFor(() => expect(strategy.value).toBe('adaptive'));
		expect(corrections.checked).toBe(true);
	}
);

it('requests only the active host and removes site overrides', async () => {
	const { origins, openOptionsPage, local, query } = fixture('https://example.org/articles');
	show();
	await status('');
	expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
	expect(document.body.classList.contains('popup')).toBe(true);
	expect(document.querySelector('header button')?.textContent).toBe('settings');
	expect(document.querySelector('h2')?.textContent).toBe('https://example.org');
	expect(document.querySelector('p')).toBeNull();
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
