export const modes = ['system', 'on', 'off', 'force'] as const;
export type Mode = (typeof modes)[number];

export function shouldApply(
  granted: boolean,
  mode: Mode,
  systemDark: boolean,
  pageDark: boolean,
  forcedColors: boolean
) {
  if (!granted || forcedColors || mode === 'off') return false;
  if (mode === 'force') return true;
  return !pageDark && (mode === 'on' || systemDark);
}
