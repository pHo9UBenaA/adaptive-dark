import type { Tuning } from '../../../domain/palette';
import type { Corrections } from '../corrections/inspect';
import { motionPlan } from '../motion';
import type { Scope, ScopeEvents } from './mutations';

type AnimationInputs = {
	tuning: Tuning;
	output: CSSStyleSheet;
	targets: Set<HTMLElement>;
	authorInk: string;
	definitions: ReadonlySet<string> | undefined;
};

export function watchAnimations(
	scope: Scope,
	{ guard, signal }: Pick<ScopeEvents, 'guard' | 'signal'>,
	corrections: Pick<Corrections, 'inspect' | 'motion' | 'publish' | 'stageMotion'>,
	{ tuning, output, targets, authorInk, definitions }: AnimationInputs
) {
	const doc = scope instanceof Document ? scope : scope.ownerDocument;
	const ink = `color:var(${authorInk},black)!important`;
	function update() {
		// Shadow-local definitions must not be substituted with document keyframes.
		const motion = motionPlan(
			doc,
			output,
			tuning,
			scope.getAnimations(),
			scope === doc && definitions !== undefined
		);
		for (const node of targets) if (node.getRootNode() === scope) corrections.inspect(node);
		targets.clear();
		for (const [node, boxes] of motion.targets) {
			if (!(node instanceof HTMLElement) || node.getRootNode() !== scope) continue;
			targets.add(node);
			let rule = '';
			for (const [pseudo, paint] of boxes) {
				if (paint === 'surface') rule += pseudo ? `&${pseudo}{${ink}}` : `${ink};`;
			}
			corrections.motion(node, rule);
		}
		return motion.css;
	}
	const changed = guard((event: Event) => {
		if (
			event instanceof AnimationEvent &&
			(!definitions || definitions.has(event.animationName))
		)
			corrections.publish(update());
	});
	for (const type of ['animationstart', 'animationend', 'animationcancel'])
		scope.addEventListener(type, changed, { capture: true, signal });
	corrections.stageMotion(update());
	return () => {
		// New consumers announce themselves via animationstart. Only active consumers can lose a mapping.
		if (targets.size) corrections.stageMotion(update());
	};
}
