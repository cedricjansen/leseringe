import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

/**
 * Refuses commits on main (NFR-REL-005), except from the release command, which sets
 * OLYMPIC_RELEASE=1. Then scans the staged files for secrets (NFR-SEC-021).
 */
const project = resolve(import.meta.dirname, '..', '..');

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

let branch = '';
try {
  branch = git('symbolic-ref', '--short', '-q', 'HEAD').trim();
} catch {
  // Detached HEAD: not main.
}
if (branch === 'main' && process.env['OLYMPIC_RELEASE'] !== '1') {
  console.error('Commits on main are not allowed. Create a branch, e.g. feature/T06-email-sign-in, and merge it.');
  process.exit(1);
}

const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
if (files.length > 0) {
  const result = spawnSync(
    process.execPath,
    [
      join(project, 'node_modules', 'secretlint', 'bin', 'secretlint.js'),
      '--secretlintrc',
      join(project, '.secretlintrc.json'),
      '--maskSecrets',
      ...files,
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error('The secret scan failed. Remove the secret before committing.');
    process.exit(1);
  }
}
