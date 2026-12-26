import { existsSync } from 'node:fs';
import { test } from 'vitest';
import { defaults, recolor, type RGB } from '../../src/domain/palette';

for (const role of ['surface', 'text', 'border'] as const) {
  test(`convert a palette of 256 ${role} colors`, async ({ bench }) => {
    const colors = Array.from({ length: 256 }, (_, index): RGB => [index, 255 - index, 128]);
    const transform = recolor;
    const tuning = defaults;
    const path = `.cache/bench/${role}.json`;
    const current = bench(role, { writeResult: path }, () =>
      colors.map((color) => transform(color, role, [32, 32, 32], tuning))
    );
    const options = { time: 250, warmupTime: 100 };
    if (existsSync(path)) await bench.compare(bench.from('previous', path), current, options);
    else await current.run(options);
  });
}
