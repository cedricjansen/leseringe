import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const hooks = resolve(import.meta.dirname, '..', '.githooks');

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'or-git-'));
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync('git', ['-c', `core.hooksPath=${hooks}`, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, OLYMPIC_RELEASE: '', ...env },
    });
  run(['init', '--initial-branch=main']);
  return { dir, run };
}

describe('NFR-REL-005: changes reach main only by merging a branch', () => {
  it('refuses a direct commit on main', () => {
    const { dir, run } = repo();
    writeFileSync(join(dir, 'a.txt'), 'a\n');
    run(['add', 'a.txt']);
    const result = run(['commit', '-m', 'feat: direct']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Commits on main are not allowed/);
  });

  it('allows a commit on a feature branch', () => {
    const { dir, run } = repo();
    run(['checkout', '-b', 'feature/T99-test']);
    writeFileSync(join(dir, 'a.txt'), 'a\n');
    run(['add', 'a.txt']);
    expect(run(['commit', '-m', 'feat: on a branch']).status).toBe(0);
  });

  it('allows the release command to commit on main', () => {
    const { dir, run } = repo();
    writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n');
    run(['add', 'CHANGELOG.md']);
    expect(run(['commit', '-m', 'chore(release): 1.0.0'], { OLYMPIC_RELEASE: '1' }).status).toBe(0);
  });
});

describe('NFR-SEC-021: secrets never enter the repository', () => {
  it('refuses a commit that contains a secret', async () => {
    const { generateKeyPairSync } = await import('node:crypto');
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' });
    const { dir, run } = repo();
    run(['checkout', '-b', 'feature/T99-test']);
    writeFileSync(join(dir, 'deploy.key'), key);
    run(['add', 'deploy.key']);
    const result = run(['commit', '-m', 'feat: add key']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/secret scan failed/);
  });
});
