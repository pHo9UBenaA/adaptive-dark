import type { Tuning } from '../../domain/palette';
import type { RenderingPolicy } from '../../domain/rendering';
import { formState } from './observation/form-state';
import { observeMutations, visitTree, type Scope } from './observation/mutations';
import { watchCorrections } from './observation/updates';
import type { createPatternReader } from './pattern';
import type { Guard } from './rollback';
import { basePalette, compileRules } from './styles/compiler';
import { auxiliarySheet } from './stylesheets';

type Activation = {
	doc: Document;
	output: CSSStyleSheet;
	tuning: Tuning;
	policy: RenderingPolicy;
	refresh: () => void;
	markerPrefix: string;
	patterns: ReturnType<typeof createPatternReader>;
	guard: Guard;
};

type Subscription = { stop: () => void; images?: () => void };

export function renderRules({
	doc,
	output,
	tuning,
	policy,
	refresh,
	markerPrefix,
	patterns,
	guard,
}: Activation) {
	const active = new Map<Scope, Subscription>();
	const base = basePalette(doc, tuning, policy);
	const watchForms = formState(doc, guard);
	let serial = 0;
	function stop() {
		for (const subscription of active.values()) subscription.stop();
		active.clear();
	}
	function discover(node: HTMLElement) {
		if (node.shadowRoot && !active.has(node.shadowRoot))
			attach(node.shadowRoot, auxiliarySheet());
	}
	function pruneScopes() {
		for (const [root, subscription] of active) {
			if (root instanceof ShadowRoot && root.host.getRootNode({ composed: true }) !== doc) {
				subscription.stop();
				active.delete(root);
			}
		}
	}
	function attach(scope: Scope, sheet: CSSStyleSheet) {
		// A moved node can be bound in its new root before the old observer releases it.
		const marker = scope === doc ? markerPrefix : `${markerPrefix}-${++serial}`;
		const plan = compileRules(scope, sheet, marker, base);
		sheet.replaceSync(plan.css);
		scope.adoptedStyleSheets.push(sheet);
		const controller = new AbortController();
		const subscription: Subscription = {
			stop() {
				controller.abort();
				scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter(
					(item) => item !== sheet
				);
			},
		};
		active.set(scope, subscription);
		const events = {
			signal: controller.signal,
			guard,
			refresh,
			discover,
			pruneScopes,
			markerPrefix,
		};
		if (plan.corrections) {
			subscription.images = watchCorrections(scope, events, {
				plan: plan.corrections,
				tuning,
				policy,
				output,
				readPattern: patterns.read,
				watchForms,
			});
		} else if (policy.selectors) {
			visitTree(scope, discover);
			observeMutations(scope, events);
		}
	}
	try {
		attach(doc, output);
	} catch (error) {
		stop();
		throw error;
	}
	if (policy.corrections)
		patterns.onReady(
			guard(() => {
				for (const subscription of active.values()) subscription.images?.();
			})
		);
	return { stop, scopes: () => active.keys() };
}
