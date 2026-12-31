import { afterEach, expect, it, vi } from 'vitest';

import { motionPlan } from '../../src/adapters/dom/motion';
import { createPage } from '../../src/adapters/dom/page';
import { defaults } from '../../src/domain/palette';

const page = createPage(document);
const article = document.createElement('article');
const style = document.createElement('style');
const pulse = '@keyframes pulse {from {background-color:white} to {background-color:red}}';
const animation = 'animation:pulse 1s linear infinite alternate paused';
function setup(definition = pulse, extra = '') {
	style.textContent = `${definition} article{color:black;${animation}} ${extra}`;
	document.body.append(style, article);
	const active = article.getAnimations()[0];
	if (!active) throw new Error('Expected animation');
	active.currentTime = 500;
	return active;
}
const fill = () => getComputedStyle(article).backgroundColor;
afterEach(() => {
	page.restore();
	document.body.replaceChildren();
	article.removeAttribute('style');
});

it('bounds every channel of the mapped stops independently of the current frame', () => {
	const active = setup(pulse.replace('white', 'rgb(255,255,255)'));
	const plan = motionPlan(document, new CSSStyleSheet(), defaults, [active]);
	expect(plan.targets.get(article)?.get('')).toEqual([117, 38, 47]);
	expect(plan.css).toContain('background-color:rgb(117 0 0)');
});

it('does not promote conditional sheets or context-dependent colors to unconditional keyframes', () => {
	const active = setup();
	const output = new CSSStyleSheet();
	const css = () => motionPlan(document, output, defaults, [active]).css;
	expect(css()).not.toBe('');
	style.media = 'screen';
	expect(css()).toBe('');
	style.media = '';
	const rule = style.sheet?.cssRules[0];
	if (!(rule instanceof CSSKeyframesRule)) throw new Error('Missing definition');
	const first = rule.findRule('0%');
	if (!first) throw new Error('Missing start');
	for (const value of ['currentcolor', 'oklch(1 0 0)', 'rgba(255,255,255,0.9)']) {
		first.style.backgroundColor = value;
		expect(css(), value).toBe('');
	}
});

it('rejects page canvas and additive animations even when the same definition works on a card', () => {
	const active = setup();
	if (!(active.effect instanceof KeyframeEffect)) throw new Error('Missing effect');
	const effect = active.effect;
	const css = () => motionPlan(document, new CSSStyleSheet(), defaults, [active]).css;
	expect(css()).not.toBe('');
	for (const target of [document.body, document.documentElement]) {
		effect.target = target;
		expect(css()).toBe('');
	}
	effect.target = article;
	effect.composite = 'add';
	expect(css()).toBe('');
	effect.composite = 'replace';
	const host = document.createElement('div');
	document.body.append(host);
	const shadow = host.attachShadow({ mode: 'open' });
	const local = document.createElement('span');
	shadow.append(local);
	effect.target = local;
	expect(css()).toBe('');
});

it('ignores a transform-only effect and keeps independently animated ink and surface unpinned', () => {
	document.body.append(article);
	const plan = (animations: Animation[]) =>
		motionPlan(document, new CSSStyleSheet(), defaults, animations)
			.targets.get(article)
			?.get('');
	const transform = article.animate([{ transform: 'scale(1)' }, { transform: 'scale(2)' }], 1000);
	const ink = article.animate([{ color: 'red' }, { color: 'blue' }], 1000);
	const surface = article.animate(
		[{ backgroundColor: 'white' }, { backgroundColor: 'red' }],
		1000
	);
	expect(plan([transform])).toBeUndefined();
	expect(plan([surface])).toBe('surface');
	expect(plan([ink, surface])).toBe('ink');
	expect(plan([surface, ink])).toBe('ink');
	for (const animation of [transform, ink, surface]) animation.cancel();
});

it('keeps the same CSS timeline and restores the latest author edit', () => {
	const active = setup();
	expect(fill()).toBe('rgb(255, 128, 128)');
	page.apply(defaults);
	expect(fill()).toBe('rgb(76, 19, 24)');
	expect(article.getAnimations()[0]).toBe(active);
	expect(active.currentTime).toBe(500);
	active.currentTime = 1000;
	expect(fill()).toBe('rgb(117, 0, 0)');
	active.currentTime = 1500;
	expect(fill()).toBe('rgb(76, 19, 24)');
	const rule = style.sheet?.cssRules[0];
	if (!(rule instanceof CSSKeyframesRule)) throw new Error('Expected pulse');
	const last = rule.findRule('100%');
	if (!last) throw new Error('Expected last stop');
	last.style.backgroundColor = 'blue';
	page.restore();
	expect(fill()).toBe('rgb(128, 128, 255)');
	expect(active.currentTime).toBe(1500);
});

it('does not bind a sampled animation frame as a static residual color', async () => {
	const active = setup(pulse, '.unused{color:var(--ink)}');
	page.apply(defaults);
	expect(fill()).toBe('rgb(76, 19, 24)');
	active.currentTime = 1000;
	article.dispatchEvent(new Event('pointerover'));
	await new Promise(requestAnimationFrame);
	expect(fill()).toBe('rgb(117, 0, 0)');
	active.currentTime = 0;
	expect(fill()).toBe('rgb(35, 38, 47)');
});

it('keeps generated content and multiple consumers on the same mapped name', () => {
	setup(pulse, `article::before{content:'badge';${animation}} aside{${animation}}`);
	const aside = document.createElement('aside');
	document.body.append(aside);
	for (const a of document.getAnimations()) a.currentTime = 1000;
	page.apply(defaults);
	expect(getComputedStyle(article, '::before').backgroundColor).toBe('rgb(117, 0, 0)');
	expect(getComputedStyle(aside).backgroundColor).toBe('rgb(117, 0, 0)');
});

it.each([
	pulse + pulse,
	`@media all {${pulse}}`,
	pulse.replace('white', 'transparent'),
	pulse.replace('white', 'var(--bg,white)'),
	pulse.replace('from', '20%'),
	pulse.replace('white', 'white;transform:scale(1)'),
])('does not freeze ambiguous or mixed effects: %s', (definition) => {
	const active = setup(definition);
	const original = fill();
	page.apply(defaults);
	expect(fill()).toBe(original);
	active.currentTime = 1000;
	expect(fill()).toBe('rgb(255, 0, 0)');
});

it('keeps host and pseudo mappings independent when one name cannot be rewritten', () => {
	setup(
		`${pulse}@keyframes translucent{from{background-color:transparent}to{background-color:red}}`,
		`article::before{content:'x';${animation};animation-name:translucent}`
	);
	for (const a of document.getAnimations()) a.currentTime = 500;
	page.apply(defaults);
	expect(fill()).toBe('rgb(76, 19, 24)');
	const badge = getComputedStyle(article, '::before');
	expect(badge.backgroundColor).toBe('rgba(255, 0, 0, 0.5)');
	expect(badge.color).toBe('rgb(0, 0, 0)');
	expect(getComputedStyle(article).color).toBe('rgb(232, 232, 232)');
});

it('does not substitute a definition when an unreadable sheet may shadow it', () => {
	setup();
	const other = document.createElement('style');
	document.body.append(other);
	if (!other.sheet) throw new Error('Missing sheet');
	vi.spyOn(other.sheet, 'cssRules', 'get').mockImplementation(() => {
		throw new DOMException('opaque', 'SecurityError');
	});
	page.apply(defaults);
	expect(fill()).toBe('rgb(255, 128, 128)');
	expect(getComputedStyle(article).color).toBe('rgb(0, 0, 0)');
});

it('releases the author ink when an ambiguous background animation stops', () => {
	const active = setup(pulse + pulse);
	page.apply(defaults);
	expect(getComputedStyle(article).color).toBe('rgb(0, 0, 0)');
	active.cancel();
	article.dispatchEvent(new AnimationEvent('animationcancel', { animationName: 'pulse' }));
	expect(getComputedStyle(article).color).toBe('rgb(232, 232, 232)');
	expect(article.getAttributeNames()).toEqual([]);
});

it('does not let a static background override script-driven surface changes', () => {
	document.body.append(article);
	const a = article.animate([{ backgroundColor: 'white' }, { backgroundColor: 'blue' }], 1000);
	a.pause();
	a.currentTime = 0;
	page.apply(defaults);
	expect(fill()).toBe('rgb(255, 255, 255)');
	a.currentTime = 500;
	expect(fill()).toBe('rgb(128, 128, 255)');
	a.cancel();
});

it('keeps script-owned ink animation under author control', () => {
	document.body.append(article);
	const a = article.animate([{ color: 'red' }, { color: 'blue' }], 1000);
	a.pause();
	a.currentTime = 0;
	page.apply(defaults);
	expect(getComputedStyle(article).color).toBe('rgb(255, 0, 0)');
	a.currentTime = 500;
	expect(getComputedStyle(article).color).toBe('rgb(128, 0, 128)');
	a.cancel();
});

it('withdraws a shared mapping if a new consumer blends the same name with an image', async () => {
	const active = setup();
	page.apply(defaults);
	const mapped = getComputedStyle(article).color;
	const mixed = document.createElement('aside');
	mixed.style.cssText = `${animation};background-image:linear-gradient(white,red)`;
	document.body.append(mixed);
	await vi.waitFor(() => expect(fill()).toBe('rgb(255, 128, 128)'));
	expect(getComputedStyle(article).color).toBe('rgb(0, 0, 0)');
	mixed.remove();
	await vi.waitFor(() => expect(fill()).toBe('rgb(76, 19, 24)'));
	expect(getComputedStyle(article).color).toBe(mapped);
	expect(active.currentTime).toBe(500);
});

it('keeps a delayed animation readable before its first active frame', () => {
	setup(pulse, 'article{animation-delay:10s;background-color:white}');
	page.apply(defaults);
	expect(fill()).toBe('rgb(35, 38, 47)');
	expect(getComputedStyle(article).color).toBe('rgb(232, 232, 232)');
});

it('handles an animation that starts and ends without any DOM mutations', async () => {
	const active = setup();
	active.cancel();
	page.apply(defaults);
	const staticColor = fill();
	active.play();
	active.currentTime = 500;
	active.pause();
	article.dispatchEvent(new AnimationEvent('animationstart'));
	await vi.waitFor(() => expect(fill()).toBe('rgb(76, 19, 24)'));
	active.cancel();
	article.dispatchEvent(new AnimationEvent('animationcancel'));
	await vi.waitFor(() => expect(fill()).toBe(staticColor));
});

it('withdraws animation output on cancellation', async () => {
	setup();
	page.apply(defaults);
	article.style.cssText = 'animation:none;background:white';
	await vi.waitFor(() => expect(fill()).toBe('rgb(35, 38, 47)'));
});
