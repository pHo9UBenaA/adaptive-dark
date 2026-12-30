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

it('leaves readable state selectors to Chrome without observing arbitrary attributes', async () => {
	const sheet = authorSheet();
	sheet.replaceSync('article{background:white}article[open]:has(span){background:red}');
	box.append(document.createElement('span'));
	const observe = vi.spyOn(MutationObserver.prototype, 'observe');
	page.apply(defaults);
	expect(observe).toHaveBeenCalledWith(
		document,
		expect.objectContaining({ attributeFilter: ['style', 'role', 'popover'] })
	);
	const writes = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
	box.toggleAttribute('open', true);
	expect(color()).toBe('rgb(106, 0, 0)');
	box.removeAttribute('open');
	await Promise.resolve();
	expect(color()).toBe('rgb(29, 29, 29)');
	expect(writes).not.toHaveBeenCalled();
	box.replaceChildren();
});

it('matches a fresh conversion after same-count CSSOM edits and sheet replacement', () => {
	vi.useFakeTimers();
	const author = authorSheet();
	page.apply(defaults);
	const rule = author.cssRules[0];
	if (!(rule instanceof CSSStyleRule)) throw new Error('Missing article rule');
	expect(color()).toBe('rgb(29, 29, 29)');
	rule.style.backgroundColor = 'red';
	vi.advanceTimersByTime(500);
	expect(color()).toBe('rgb(106, 0, 0)');
	const edited = color();
	page.apply(defaults);
	expect(color()).toBe(edited);
	const replacement = new CSSStyleSheet();
	replacement.replaceSync('article { background: white }');
	document.adoptedStyleSheets = [replacement];
	vi.advanceTimersByTime(500);
	expect(color()).toBe('rgb(29, 29, 29)');
	page.restore();
	expect(document.adoptedStyleSheets).toEqual([replacement]);
	expect(color()).toBe('rgb(255, 255, 255)');
});

it('checks the native theme on stylesheet edits even while conversion is skipped', () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	sheet.replaceSync('body { background:black }');
	const refresh = vi.fn();
	page.watchTheme(refresh);
	sheet.replaceSync('body { background:white }');
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledOnce();
});

it('pauses checks in hidden tabs and cancels pending work on restore', () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
	const refresh = vi.fn();
	const reads = vi.spyOn(sheet, 'cssRules', 'get');
	page.apply(defaults);
	page.watchTheme(refresh);
	reads.mockClear();
	sheet.replaceSync('article {background:green}');
	vi.advanceTimersByTime(2000);
	expect(reads).not.toHaveBeenCalled();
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

it('resumes expensive scans between polls so late declarations do not wait a full interval per slice', () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	sheet.replaceSync('.unused{color:red}'.repeat(1024) + 'article {background:white}');
	const refresh = vi.fn();
	page.watchTheme(refresh);
	const last = sheet.cssRules[1024];
	if (!(last instanceof CSSStyleRule)) throw new Error('Missing final rule');
	last.style.backgroundColor = 'red';
	let now = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => ++now);
	vi.advanceTimersByTime(500);
	expect(refresh).not.toHaveBeenCalled();
	vi.advanceTimersByTime(350);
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

it('does not sample its own rules or poll after hiding a visible tab', () => {
	vi.useFakeTimers();
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
	const author = authorSheet();
	page.apply(defaults);
	const output = document.adoptedStyleSheets.at(-1);
	if (!output) throw new Error('Missing output');
	const own = vi.spyOn(output, 'cssRules', 'get');
	const reads = vi.spyOn(author, 'cssRules', 'get');
	vi.advanceTimersByTime(950);
	expect(reads).toHaveBeenCalledTimes(2);
	expect(own).not.toHaveBeenCalled();
	hidden.mockReturnValue(true);
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(1000);
	expect(reads).toHaveBeenCalledTimes(2);
});

it('coalesces viewport changes and cancels the next frame on teardown', () => {
	vi.useFakeTimers();
	const refresh = vi.fn();
	page.watchTheme(refresh);
	window.dispatchEvent(new Event('resize'));
	window.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(50);
	expect(refresh).toHaveBeenCalledOnce();
	window.dispatchEvent(new Event('resize'));
	page.restore();
	vi.advanceTimersByTime(50);
	expect(refresh).toHaveBeenCalledOnce();
});

it('replaces inactive theme subscriptions without retaining their callback or CSS scan', async () => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	const first = vi.fn();
	const current = vi.fn();
	page.watchTheme(first);
	document.body.classList.add('old');
	await Promise.resolve();
	page.watchTheme(current, 'fixed');
	vi.advanceTimersToNextFrame();
	expect(first).not.toHaveBeenCalled();
	const reads = vi.spyOn(sheet, 'cssRules', 'get');
	document.body.classList.remove('old');
	await Promise.resolve();
	document.body.classList.add('second');
	await Promise.resolve();
	document.body.classList.remove('second');
	await Promise.resolve();
	vi.advanceTimersByTime(500);
	expect(first).not.toHaveBeenCalled();
	expect(current).toHaveBeenCalledOnce();
	expect(reads).not.toHaveBeenCalled();
	page.restore();
	document.body.removeAttribute('class');
	await Promise.resolve();
	vi.advanceTimersToNextFrame();
	expect(first).not.toHaveBeenCalled();
});

it('keeps the active shadow stylesheet watcher while installing theme detection', () => {
	vi.useFakeTimers();
	const host = document.createElement('div');
	const root = host.attachShadow({ mode: 'open' });
	const sheet = new CSSStyleSheet();
	sheet.replaceSync('span{background:white}');
	root.adoptedStyleSheets.push(sheet);
	document.body.append(host);
	page.apply(defaults);
	const refresh = vi.fn();
	page.watchTheme(refresh);
	sheet.replaceSync('span{background:red}');
	vi.advanceTimersByTime(500);
	expect(refresh).toHaveBeenCalledOnce();
});

it.each(['scan', 'resize'])('restores output when a deferred %s fails', (source) => {
	vi.useFakeTimers();
	const sheet = authorSheet();
	page.apply(defaults);
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new Error('read interrupted');
	});
	if (source === 'resize') window.dispatchEvent(new Event('resize'));
	expect(() => vi.advanceTimersByTime(500)).toThrow('read interrupted');
	expect(document.adoptedStyleSheets).toEqual([...original, sheet]);
	expect(color()).toBe('rgb(255, 255, 255)');
	vi.advanceTimersByTime(1000);
});

it('rolls back on unexpected author stylesheet read errors', () => {
	const sheet = authorSheet();
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('failed read', 'InvalidStateError');
	});
	expect(() => page.apply(defaults)).toThrow('failed read');
	expect(color()).toBe('rgb(255, 255, 255)');
	expect(document.adoptedStyleSheets).toEqual([...original, sheet]);
});

it('tracks silent form state and unlisted attributes behind opaque rules, then stops on restore', () => {
	vi.useFakeTimers();
	const input = document.createElement('input');
	input.type = 'checkbox';
	const sheet = authorSheet();
	box.append(input);
	sheet.replaceSync(
		'article{background:white}article:has(:checked),article[notice]{background:red}'
	);
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('unreadable', 'SecurityError');
	});
	page.apply(defaults);
	expect(color()).toBe('rgb(29, 29, 29)');
	input.checked = true;
	vi.advanceTimersByTime(900);
	expect(color()).toBe('rgb(106, 0, 0)');
	input.checked = false;
	box.dispatchEvent(new Event('pointerover', { bubbles: true }));
	vi.advanceTimersByTime(30);
	expect(color()).toBe('rgb(29, 29, 29)');
	box.setAttribute('notice', '');
	vi.advanceTimersByTime(900);
	expect(color()).toBe('rgb(106, 0, 0)');
	page.restore();
	box.removeAttribute('notice');
	vi.advanceTimersByTime(900);
	expect(color()).toBe('rgb(255, 255, 255)');
});

it('tolerates opaque sheets and notices edits to an open shadow stylesheet', () => {
	vi.useFakeTimers();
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
	vi.advanceTimersByTime(500);
	expect(color()).toBe('rgb(106, 0, 0)');
	page.restore();
	expect(shadow.adoptedStyleSheets).toEqual([local]);
});
