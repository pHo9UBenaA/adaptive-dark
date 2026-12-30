import { recolor, type RGB, type Tuning } from '../../domain/palette';
import { colorReader } from './colors';
import { sources } from './stylesheets';

export type AnimatedPaint = RGB | 'ink' | 'surface';
type Boxes = Map<string, AnimatedPaint>;
export type Motion = ReadonlyMap<Element, ReadonlyMap<string, AnimatedPaint>>;

// Only complete, literal background stops have a mapping independent of the
// consumer's inherited color. Never copy a shorthand or drop other properties.
function mapStops(rule: CSSKeyframesRule, tuning: Tuning) {
	const read = colorReader();
	const stops: string[] = [];
	let upper: RGB = [0, 0, 0];
	const offsets = new Set<string>();
	for (const frame of rule.cssRules) {
		if (!(frame instanceof CSSKeyframeRule)) return;
		const value = frame.style.backgroundColor;
		if (
			frame.style.length !== 1 ||
			!value ||
			(/[()]/.test(value) && !value.startsWith('rgb(')) ||
			value === 'currentcolor'
		)
			return;
		const source = read(value);
		if (source?.alpha !== 1) return;
		const [r, g, b] = recolor(source.color, 'surface', upper, tuning);
		upper = [Math.max(upper[0], r), Math.max(upper[1], g), Math.max(upper[2], b)];
		offsets.add(frame.keyText);
		stops.push(`${frame.keyText}{background-color:rgb(${r} ${g} ${b})}`);
	}
	if (!offsets.has('0%') || !offsets.has('100%')) return;
	return { upper, css: `@keyframes ${CSS.escape(rule.name)}{${stops.join('')}}` };
}

function definitions(doc: Document, output: CSSStyleSheet) {
	const unique = new Map<string, CSSKeyframesRule | undefined>();
	function visit(entries: CSSRuleList, conditional: boolean) {
		for (const rule of entries) {
			if (rule instanceof CSSKeyframesRule)
				unique.set(rule.name, conditional || unique.has(rule.name) ? undefined : rule);
			else if (rule instanceof CSSGroupingRule) visit(rule.cssRules, true);
		}
	}
	for (const { sheet, entries } of sources(doc, output)) {
		if (!entries) return new Map<string, CSSKeyframesRule>();
		visit(entries, sheet.disabled || Boolean(sheet.media.mediaText) || !!sheet.ownerRule);
	}
	return unique;
}

export function motionPlan(
	doc: Document,
	output: CSSStyleSheet,
	tuning: Tuning,
	animations: Animation[],
	mapDefinitions = true
) {
	const targets = new Map<Element, Boxes>();
	const consumers = new Map<string, { boxes: Boxes; pseudo: string }[]>();
	const blocked = new Set<string>();
	const css: string[] = [];
	for (const animation of animations) {
		if (animation instanceof CSSTransition) continue;
		const effect = animation.effect;
		if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
		// A delayed effect without backwards fill still shows the author's static pair.
		if (effect.getComputedTiming().progress === null) continue;
		const element = effect.target;
		const frames = effect.getKeyframes();
		const ink = frames.some((frame) => 'color' in frame);
		if (!ink && !frames.some((frame) => 'backgroundColor' in frame)) continue;
		const pseudo = effect.pseudoElement ?? '';
		const boxes = targets.get(element) ?? new Map<string, AnimatedPaint>();
		targets.set(element, boxes);
		boxes.set(pseudo, ink || boxes.get(pseudo) === 'ink' ? 'ink' : 'surface');
		if (!(animation instanceof CSSAnimation)) continue;
		const name = animation.animationName;
		const style = getComputedStyle(element, pseudo);
		if (
			ink ||
			element.getRootNode() !== doc ||
			element === doc.body ||
			element === doc.documentElement ||
			effect.composite !== 'replace' ||
			style.animationName.includes(',') ||
			style.backgroundImage !== 'none'
		)
			blocked.add(name);
		const users = consumers.get(name) ?? [];
		users.push({ boxes, pseudo });
		consumers.set(name, users);
	}
	if (mapDefinitions && consumers.size) {
		const rules = definitions(doc, output);
		for (const [name, users] of consumers) {
			const rule = rules.get(name);
			if (!rule || blocked.has(name)) continue;
			const mapped = mapStops(rule, tuning);
			if (!mapped) continue;
			css.push(mapped.css);
			for (const { boxes, pseudo } of users)
				if (boxes.get(pseudo) === 'surface') boxes.set(pseudo, mapped.upper);
		}
	}
	return { targets, css: css.join('') };
}
