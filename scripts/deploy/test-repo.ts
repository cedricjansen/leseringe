import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A throwaway git repository for testing the release and deploy commands. */
export function testRepo(): { dir: string; git: (...args: string[]) => string; commit: (message: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), 'or-repo-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, OLYMPIC_RELEASE: '1' },
    }).trim();
  git('init', '--initial-branch=main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'x', version: '0.0.0' }, null, 2)}\n`);
  writeFileSync(join(dir, 'package-lock.json'), `${JSON.stringify({ name: 'x', version: '0.0.0', packages: { '': { name: 'x', version: '0.0.0' } } }, null, 2)}\n`);
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n');
  let n = 0;
  const commit = (message: string) => {
    writeFileSync(join(dir, `file${String(n++)}.txt`), message);
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  commit('build: start');
  return { dir, git, commit };
}
