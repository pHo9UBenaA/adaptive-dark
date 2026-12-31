import { expect, inject, it } from 'vitest';

import { activationPolicy, shouldApply } from '../../src/domain/access';

function activeOnLightPage(granted: boolean, enabled: boolean) {
	const policy = activationPolicy(granted, enabled ? 'on' : 'off', false, false);
	return shouldApply(policy, false);
}

it('covers every access transition and replays the Quint traces', () => {
	const bits = [false, true];
	const edges = new Set<string>();
	for (const granted of bits)
		for (const enabled of bits) {
			for (const next of bits) {
				for (const [permission, preference] of [
					[next, enabled],
					[granted, next],
				] as const) {
					expect(activeOnLightPage(permission, preference)).toBe(
						permission && preference
					);
					edges.add(`${granted}:${enabled}:${permission}:${preference}`);
				}
			}
		}
	expect(edges.size).toBe(12);
	for (const raw of inject('accessTraces')) {
		const trace: unknown = JSON.parse(raw);
		if (
			!trace ||
			typeof trace !== 'object' ||
			!('states' in trace) ||
			!Array.isArray(trace.states)
		)
			throw new Error('Invalid trace');
		const steps: unknown[] = trace.states;
		expect(trace.states.length).toBeGreaterThan(1);
		for (const step of steps) {
			if (!step || typeof step !== 'object' || !('state' in step))
				throw new Error('Invalid step');
			const { state } = step;
			if (
				!state ||
				typeof state !== 'object' ||
				!('granted' in state) ||
				typeof state.granted !== 'boolean' ||
				!('enabled' in state) ||
				typeof state.enabled !== 'boolean' ||
				!('active' in state)
			)
				throw new Error('Invalid state');
			expect(activeOnLightPage(state.granted, state.enabled)).toBe(state.active);
		}
	}
});

it('respects OS preferences, native dark pages, forced colors and revocation', () => {
	for (const os of [false, true])
		for (const dark of [false, true]) {
			expect(shouldApply(activationPolicy(true, 'system', os, false), dark)).toBe(
				os && !dark
			);
			expect(shouldApply(activationPolicy(true, 'on', os, false), dark)).toBe(!dark);
			expect(shouldApply(activationPolicy(true, 'force', os, false), dark)).toBe(true);
			expect(shouldApply(activationPolicy(false, 'force', os, false), dark)).toBe(false);
			expect(shouldApply(activationPolicy(true, 'force', os, true), dark)).toBe(false);
		}
});
