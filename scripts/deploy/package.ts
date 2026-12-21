import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git } from './git.ts';
import type { Deployable } from './refs.ts';

/** What the server needs to run, migrate and activate a release. Tests stay behind. */
export const PACKAGE_CONTENTS = [
  'package.json',
  'package-lock.json',
  '.npmrc',
  '.node-version',
  'config/app.yaml',
  // Each deploy target's overrides (APP_ENV) and the mail texts.
  'config/app.production.yaml',
  'config/app.staging.yaml',
  'config/mail',
  'dist',
  'src/server',
  'scripts/db-migrate.ts',
  // FR-RBAC-003: the first admin's invitation, created on the server.
  'scripts/invite-admin.ts',
  'scripts/deploy/activate.ts',
  // NFR-SEC-014: the nightly backup with its restore test.
  'scripts/backup.ts',
  // Sample data for staging only; it runs only when the staging command allows it.
  'scripts/demo-data.ts',
];

function run(command: string, cwd: string): void {
  const result = spawnSync(command, { cwd, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error(`"${command}" failed.`);
}

function tarBinary(): string {
  const system = 'C:\\Windows\\System32\\tar.exe';
  return process.platform === 'win32' && existsSync(system) ? system : 'tar';
}

/**
 * Builds the commit in a clean checkout of its own, exactly as committed (NFR-REL-003: a release
 * can be rebuilt from its tag), and packs it. Returns the path of the package.
 */
export function buildPackage(repo: string, deployable: Deployable): string {
  const work = mkdtempSync(join(tmpdir(), 'or-build-'));
  const out = mkdtempSync(join(tmpdir(), 'or-package-'));
  git(repo, 'worktree', 'add', '--detach', work, deployable.commit);
  try {
    run('npm ci --no-audit --no-fund', work);
    run('npm run build', work);
    const built = (JSON.parse(readFileSync(join(work, 'dist', 'build-info.json'), 'utf8')) as { version: string }).version;
    if (built !== deployable.version) throw new Error(`Built version ${built}, expected ${deployable.version}.`);
    const file = join(out, `${deployable.version}.tgz`);
    const tar = spawnSync(
      tarBinary(),
      ['-czf', file, '--exclude=*.test.ts', '--exclude=*.test.tsx', '-C', work, ...PACKAGE_CONTENTS],
      { stdio: 'inherit' },
    );
    if (tar.status !== 0) throw new Error('Packing the release failed.');
    return file;
  } finally {
    git(repo, 'worktree', 'remove', '--force', work);
    rmSync(work, { recursive: true, force: true });
  }
}
