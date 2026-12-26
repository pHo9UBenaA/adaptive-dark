import type { RGB } from './palette';

export function accent(samples: readonly RGB[]): RGB | undefined {
  const counts = new Map<string, { color: RGB; count: number }>();
  for (const color of samples) {
    if (Math.max(...color) - Math.min(...color) < 40) continue;
    const key = color.join(',');
    counts.set(key, { color, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const [first, second] = [...counts.values()].sort((a, b) => b.count - a.count);
  if (!first || first.count < 2 || first.count === second?.count) return undefined;
  return first.color;
}
export function blend(top: RGB, base: RGB, opacity: number): RGB {
  const channel = (index: 0 | 1 | 2) =>
    Math.round(base[index] + (top[index] - base[index]) * opacity);
  return [channel(0), channel(1), channel(2)];
}
