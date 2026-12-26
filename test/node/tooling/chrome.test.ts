import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import checksums from '../../browser/chrome-checksums.json';
import manifest from '../../../src/assets/manifest.json';
it('pins a verified archive for each platform and manifest boundary', () => {
  const versions = Object.keys(checksums);
  expect(versions[0]?.split('.')[0]).toBe(manifest.minimum_chrome_version);
  expect(versions).toHaveLength(2);
  for (const [version, platforms] of Object.entries(checksums)) {
    expect(version).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    expect(Object.keys(platforms).sort()).toEqual(['linux64', 'mac-arm64', 'win64']);
    for (const hash of Object.values(platforms)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  }
});
it('rejects unknown browser selections and damaged downloads before extraction', () => {
  const run = (boundary: string, ...args: string[]) =>
    spawnSync('bash', ['scripts/chrome-compat.sh', boundary, ...args], { encoding: 'utf8' });
  expect(run('invalid').stderr).toContain('Unknown browser boundary');
  const invalid = run('minimum', 'package.json');
  expect(invalid.status).not.toBe(0);
  expect(invalid.stderr).toContain('SHA-256 mismatch');
});
