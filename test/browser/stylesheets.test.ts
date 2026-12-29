import { afterEach, expect, it, vi } from 'vitest';

import { createPage } from '../../src/adapters/dom/page';
import { createSampler } from '../../src/adapters/dom/sampling';
import { dependencies } from '../../src/adapters/dom/stylesheets';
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

it('enables only the observation needed by the author selectors in each scope', () => {
	const scope = document.createElement('div').attachShadow({ mode: 'open' });
	const sheet = new CSSStyleSheet();
	const output = new CSSStyleSheet();
	output.replaceSync('a:hover + b::before { color:red!important }');
	scope.adoptedStyleSheets = [sheet, output];
	const { attributes, ...flags } = dependencies(scope, output);
	expect(attributes).toEqual(
		expect.arrayContaining([
			'id',
			'class',
			'style',
			'data-theme',
			'hidden',
			'disabled',
			'aria-selected',
			'aria-pressed',
		])
	);
	expect(flags).toEqual({
		opaque: false,
		verifyPairs: false,
		mutationScope: 'local',
		relatedInteraction: false,
		containers: false,
		generated: false,
	});
	for (const selector of ['a:hover', 'a:focus', 'a:active', 'a:checked', 'a[open]']) {
		sheet.replaceSync(`${selector}{color:red}`);
		expect(dependencies(scope, output)).toMatchObject({
			mutationScope: 'local',
			relatedInteraction: false,
			containers: false,
		});
	}
	for (const [selector, mutationScope] of [
		['a + b', 'forward'],
		['a ~ b', 'forward'],
		['a:first-child', 'forward'],
		['a:last-child', 'siblings'],
		['a:only-child', 'siblings'],
		['a:nth-child(2)', 'forward'],
		['a:has(b)', 'document'],
	]) {
		sheet.replaceSync(`${selector}{color:red}`);
		expect(dependencies(scope, output)).toMatchObject({
			mutationScope,
			relatedInteraction: false,
		});
	}
	for (const selector of ['a:hover + b', 'a:focus-within', 'a:active ~ b', 'a:has(:checked)']) {
		sheet.replaceSync(`${selector}{color:red}`);
		expect(dependencies(scope, output)).toMatchObject({
			relatedInteraction: true,
		});
	}
	sheet.replaceSync('');
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('Opaque', 'SecurityError');
	});
	expect(dependencies(scope, output)).toMatchObject({
		verifyPairs: true,
		mutationScope: 'document',
		relatedInteraction: true,
	});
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

it('rolls back on unexpected author stylesheet read errors', () => {
	const sheet = authorSheet();
	vi.spyOn(sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('failed read', 'InvalidStateError');
	});
	expect(() => page.apply(defaults)).toThrow('failed read');
	expect(color()).toBe('rgb(255, 255, 255)');
	expect(document.adoptedStyleSheets).toEqual([...original, sheet]);
});

it('rotates bounded samples, skips removed and hidden nodes and restores markers after a read failure', () => {
	vi.spyOn(performance, 'now').mockReturnValue(0);
	const sample = createSampler('data-test-output', (node) => node.parentElement);
	const nodes = Array.from({ length: 15 }, () => document.createElement('div'));
	document.body.append(...nodes);
	for (const node of nodes) {
		node.textContent = 'sample';
		sample.record(node);
		node.dataset.testOutput = 'row';
	}
	const removed = nodes[0],
		hidden = nodes[1],
		last = nodes[14];
	if (!removed || !hidden || !last) throw new Error('missing rows');
	sample.forget(removed);
	removed.style.color = 'red';
	hidden.style.cssText = 'display:none;color:blue';
	last.style.color = 'green';
	expect(sample.changed()).toBe(false);
	expect(sample.changed()).toBe(true);
	vi.spyOn(window, 'getComputedStyle').mockImplementationOnce(() => {
		throw new Error('read failed');
	});
	expect(sample.changed).toThrow('read failed');
	for (const node of nodes) expect(node.dataset.testOutput).toBe('row');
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
