import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, isClean } from './git.ts';
import { root } from './targets.ts';
import { addToChangelog, bumpFor, changelogEntry, nextVersion, TAG, type Bump, type Commit } from './versioning.ts';

export interface ReleaseOptions {
  readonly cwd: string;
  readonly override?: Bump;
  /** Runs all checks and tests; must throw if anything fails. */
  readonly check: () => void;
  readonly today?: string;
}

function lastRelease(cwd: string): { tag: string; version: string } | undefined {
  const tags = git(cwd, 'tag', '--list', 'v*', '--merged', 'HEAD', '--sort=-v:refname').split('\n').filter((t) => TAG.test(t));
  const tag = tags[0];
  if (!tag) return undefined;
  return { tag, version: TAG.exec(tag)?.[1] ?? '' };
}

function commitsSince(cwd: string, tag: string | undefined): Commit[] {
  const range = tag ? [`${tag}..HEAD`] : ['HEAD'];
  const raw = git(cwd, 'log', '--no-merges', '--format=%s%x1f%b%x1e', ...range);
  return raw
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject = '', body = ''] = entry.split('\x1f');
      return { subject: subject.trim(), body: body.trim() };
    });
}

function setVersion(file: string, version: string, lock: boolean): void {
  const json = JSON.parse(readFileSync(file, 'utf8')) as { version: string; packages?: Record<string, { version?: string }> };
  json.version = version;
  const rootPackage = json.packages?.[''];
  if (lock && rootPackage) rootPackage.version = version;
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
}

/**
 * NFR-REL-003, NFR-REL-006: on a clean, checked main, picks the next version from the commit
 * messages, writes it and the changelog, commits on main and tags vx.y.z-hash.
 */
export function release(options: ReleaseOptions): { version: string; tag: string } {
  const { cwd } = options;
  if (git(cwd, 'symbolic-ref', '--short', 'HEAD') !== 'main') throw new Error('Releases are made on main only.');
  if (!isClean(cwd)) throw new Error('The working tree has changes. Commit or remove them first.');

  const previous = lastRelease(cwd);
  const commits = commitsSince(cwd, previous?.tag);
  const bump = options.override ?? bumpFor(commits);
  if (!bump) throw new Error(`Nothing to release since ${previous?.tag ?? 'the start'}: no feat, fix or breaking commits. Use "npm run release -- patch" to release anyway.`);
  const version = nextVersion(previous?.version, bump);

  options.check();

  setVersion(join(cwd, 'package.json'), version, false);
  setVersion(join(cwd, 'package-lock.json'), version, true);
  const changelogPath = join(cwd, 'CHANGELOG.md');
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  writeFileSync(changelogPath, addToChangelog(readFileSync(changelogPath, 'utf8'), changelogEntry(version, today, commits)));

  git(cwd, 'add', 'package.json', 'package-lock.json', 'CHANGELOG.md');
  const commit = spawnSync('git', ['commit', '-q', '-m', `chore(release): ${version}`], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, OLYMPIC_RELEASE: '1' },
  });
  if (commit.status !== 0) throw new Error('The release commit failed.');
  const tag = `v${version}-${git(cwd, 'rev-parse', 'HEAD').slice(0, 7)}`;
  git(cwd, 'tag', '-a', tag, '-m', `Release ${version}`);
  return { version, tag };
}

if (import.meta.main) {
  const arg = process.argv[2];
  if (arg !== undefined && arg !== 'major' && arg !== 'minor' && arg !== 'patch') {
    console.error('Usage: npm run release [-- major|minor|patch]');
    process.exit(1);
  }
  try {
    const result = release({
      cwd: root,
      ...(arg ? { override: arg } : {}),
      check: () => {
        const run = spawnSync('npm run check', { cwd: root, stdio: 'inherit', shell: true });
        if (run.status !== 0) throw new Error('npm run check failed: nothing was released.');
      },
    });
    console.log(`Released ${result.version} as ${result.tag}. Deploy it with: npm run deploy`);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
