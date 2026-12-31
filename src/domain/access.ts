export const modes = ['system', 'on', 'off', 'force'] as const;
export type Mode = (typeof modes)[number];

type Activation = 'inactive' | 'detect' | 'always';

export function activationPolicy(
	granted: boolean,
	mode: Mode,
	systemDark: boolean,
	forcedColors: boolean
): Activation {
	if (!granted || forcedColors || mode === 'off') return 'inactive';
	if (mode === 'force') return 'always';
	return mode === 'on' || systemDark ? 'detect' : 'inactive';
}

export function shouldApply(policy: Activation, pageDark: boolean) {
	return policy === 'always' || (policy === 'detect' && !pageDark);
}
