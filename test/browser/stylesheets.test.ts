import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const original = [...document.adoptedStyleSheets];
const box = document.createElement('article');
const color = () => getComputedStyle(box).backgroundColor;

function authorSheet() {
	const sheet = new CSSStyleSheet();
	sheet.replaceSync('article { background: white }');
	document.adoptedStyleSheets.push(sheet);
	document.body.append(box);
	return sheet;
}

afterEach(() => {
	page.restore();
	document.adoptedStyleSheets = original;
	document.body.replaceChildren();
	vi.useRealTimers();
});

it('matches a fresh conversion after same-count CSSOM edits and sheet replacement', async () => {
	const author = authorSheet();
	page.apply(defaults);
	const rule = author.cssRules[0];
	if (!(rule instanceof CSSStyleRule)) throw new Error('Missing article rule');
	expect(color()).toBe('rgb(29, 29, 29)');
	rule.style.backgroundColor = 'red';
	await vi.waitFor(() => expect(color()).toBe('rgb(106, 0, 0)'));
	const edited = color();
	page.apply(defaults);
	expect(color()).toBe(edited);
	const replacement = new CSSStyleSheet();
	replacement.replaceSync('article { background: white }');
	document.adoptedStyleSheets = [replacement];
	await vi.waitFor(() => expect(color()).toBe('rgb(29, 29, 29)'));
	page.restore();
	expect(document.adoptedStyleSheets).toEqual([replacement]);
	expect(color()).toBe('rgb(255, 255, 255)');
});

it('checks the native theme on stylesheet edits even while conversion is skipped', async () => {
	const sheet = authorSheet();
	sheet.replaceSync('body { background:black }');
	const refresh = vi.fn();
	page.watchTheme(refresh);
	sheet.replaceSync('body { background:white }');
	await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
});

it('pauses checks in hidden tabs and cancels pending work on restore', () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
	const refresh = vi.fn();
	page.apply(defaults);
	page.watchTheme(refresh);
	sheet.replaceSync('article {background:green}');
	vi.advanceTimersByTime(2000);
	expect(refresh).not.toHaveBeenCalled();
	hidden.mockReturnValue(false);
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(1000);
	expect(refresh).toHaveBeenCalledOnce();
	page.restore();
	sheet.replaceSync('article {background:red}');
	window.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(2000);
	expect(refresh).toHaveBeenCalledOnce();
});

it('cancels resize work when hidden, then checks once after returning', () => {
	vi.useFakeTimers();
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
	const refresh = vi.fn();
	page.apply(defaults);
	page.watchTheme(refresh);
	window.dispatchEvent(new Event('resize'));
	window.dispatchEvent(new Event('resize'));
	hidden.mockReturnValue(true);
	document.dispatchEvent(new Event('visibilitychange'));
	window.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(500);
	expect(refresh).not.toHaveBeenCalled();
	hidden.mockReturnValue(false);
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledOnce();
});

it('continues a time-sliced scan past 128 entries and detects a late rule insertion', () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	sheet.replaceSync('.unused{color:red}'.repeat(256));
	const host = document.createElement('div');
	host.attachShadow({ mode: 'open' });
	document.body.append(host);
	const refresh = vi.fn();
	page.apply(defaults);
	page.watchTheme(refresh);
	const now = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(5);
	vi.advanceTimersByTime(450);
	expect(refresh).not.toHaveBeenCalled();
	now.mockRestore();
	sheet.insertRule('article{background:black}', sheet.cssRules.length);
	vi.advanceTimersByTime(1000);
	expect(refresh).toHaveBeenCalledOnce();
});

it('rolls back on unexpected author stylesheet read errors', () => {
	const sheet = authorSheet();
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new Error('failed read');
	});
	expect(() => page.apply(defaults)).toThrow('failed read');
	expect(color()).toBe('rgb(255, 255, 255)');
	expect(document.adoptedStyleSheets).toEqual([...original, sheet]);
});

it('tolerates opaque sheets and notices edits to an open shadow stylesheet', async () => {
	const opaque = authorSheet();
	vi.spyOn(opaque, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('unreadable', 'SecurityError');
	});
	const host = document.createElement('section');
	const shadow = host.attachShadow({ mode: 'open' });
	const local = new CSSStyleSheet();
	local.replaceSync('article { background:white }');
	shadow.adoptedStyleSheets.push(local);
	shadow.append(box);
	document.body.append(host);
	page.apply(defaults);
	local.replaceSync('article { background:red }');
	await vi.waitFor(() => expect(color()).toBe('rgb(106, 0, 0)'));
	page.restore();
	expect(shadow.adoptedStyleSheets).toEqual([local]);
});
