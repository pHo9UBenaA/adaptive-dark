// Suspending our sheet starts transitions back to the author's palette. The current
// pixel is still ours; the final keyframe contains the value that won the cascade.
export function transitionTargets(doc: Document, animations = doc.getAnimations()) {
	const targets = new Map<Element, Map<string, string>>();
	for (const animation of animations) {
		if (!(animation instanceof CSSTransition)) continue;
		const effect = animation.effect;
		if (!(effect instanceof KeyframeEffect) || !effect.target || effect.pseudoElement) continue;
		const property = animation.transitionProperty;
		const key = property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
		const value = effect.getKeyframes().at(-1)?.[key];
		if (typeof value !== 'string') continue;
		const pair = targets.get(effect.target) ?? new Map<string, string>();
		pair.set(property, value);
		targets.set(effect.target, pair);
	}
	return targets;
}
