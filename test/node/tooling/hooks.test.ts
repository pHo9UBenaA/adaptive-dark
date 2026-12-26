import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { it, expect, afterEach } from 'vitest';
const roots: string[] = [];
function root() {
  const cwd = mkdtempSync(join(tmpdir(), 'adaptive-hooks-'));
  roots.push(cwd);
  return cwd;
}
afterEach(() => {
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});
it('checks the subject and rejects incomplete contribution records', () => {
  const path = join(root(), 'message');
  function check(message: string) {
    writeFileSync(path, message);
    return spawnSync('bash', ['.githooks/commit-msg', path], { encoding: 'utf8' });
  }
  const subject = 'feat(theme): support OLED';
  const trailers =
    '\n\nAI-Contribution: provider=test; model=test; snapshot=unknown; reasoning=unknown; date=2026-01-01; scope=Add OLED\nHuman-Contribution: Selected behavior.\n';
  expect(check(subject + trailers).status).toBe(0);
  expect(check(subject).stderr).toContain('Human-Contribution');
  expect(check('update' + trailers).stderr).toContain('Conventional');
  expect(check(subject + trailers.replace('provider=', '')).stderr).toContain('AI-Contribution');
});
it('compares the pushed object, not an unstaged manifest, on either ref', () => {
  const cwd = root();
  function git(...args: string[]) {
    return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  }
  git('init', '-q');
  mkdirSync(join(cwd, 'src/assets'), { recursive: true });
  const path = join(cwd, 'src/assets/manifest.json');
  writeFileSync(path, JSON.stringify({ version: '1.0.0' }));
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  const sha = git('rev-parse', 'HEAD');
  writeFileSync(path, JSON.stringify({ version: '2.0.0' }));
  function push(local: string, remote: string, commit = sha) {
    return spawnSync('bash', [resolve('.githooks/pre-push')], {
      input: `${local} ${commit} ${remote} ${sha}\n`,
      cwd,
      encoding: 'utf8',
    });
  }
  expect(push('HEAD', 'refs/tags/v1.0.0').status).toBe(0);
  expect(push('HEAD', 'refs/tags/v2.0.0').stderr).toContain('does not match');
  expect(push('refs/heads/release/v2.0.0', 'refs/heads/main').status).toBe(1);
  expect(push('(delete)', 'refs/tags/v2.0.0', '0'.repeat(40)).status).toBe(0);
});
