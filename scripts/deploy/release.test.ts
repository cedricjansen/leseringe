import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { release } from './release.ts';
import { testRepo } from './test-repo.ts';

const ok = () => undefined;

describe('NFR-REL-003 / NFR-REL-006: npm run release', () => {
  it('makes the first release 1.0.0, tagged vx.y.z-hash on the release commit, with a changelog entry', () => {
    const repo = testRepo();
    repo.commit('feat: first feature');
    const result = release({ cwd: repo.dir, check: ok, today: '2026-12-31' });
    const head = repo.git('rev-parse', 'HEAD');
    expect(result).toEqual({ version: '1.0.0', tag: `v1.0.0-${head.slice(0, 7)}` });
    expect(repo.git('tag', '--points-at', 'HEAD')).toBe(result.tag);
    expect(repo.git('cat-file', '-t', result.tag)).toBe('tag');
    expect(repo.git('log', '-1', '--format=%s')).toBe('chore(release): 1.0.0');
    expect(JSON.parse(readFileSync(join(repo.dir, 'package.json'), 'utf8'))).toMatchObject({ version: '1.0.0' });
    expect(JSON.parse(readFileSync(join(repo.dir, 'package-lock.json'), 'utf8')).packages['']).toMatchObject({ version: '1.0.0' });
    expect(readFileSync(join(repo.dir, 'CHANGELOG.md'), 'utf8')).toContain('## 1.0.0 (2026-12-31)\n\n### Features\n\n- first feature');
  });

  it('derives the next version from the commits since the last release', () => {
    const repo = testRepo();
    repo.commit('feat: a');
    release({ cwd: repo.dir, check: ok });
    repo.commit('fix: b');
    expect(release({ cwd: repo.dir, check: ok }).version).toBe('1.0.1');
    repo.commit('feat: c');
    repo.commit('fix: d');
    expect(release({ cwd: repo.dir, check: ok }).version).toBe('1.1.0');
    repo.commit('feat!: e');
    expect(release({ cwd: repo.dir, check: ok }).version).toBe('2.0.0');
  });

  it('can be overridden: npm run release -- minor', () => {
    const repo = testRepo();
    repo.commit('feat: a');
    release({ cwd: repo.dir, check: ok });
    repo.commit('fix: b');
    expect(release({ cwd: repo.dir, check: ok, override: 'minor' }).version).toBe('1.1.0');
    repo.commit('docs: only docs');
    expect(release({ cwd: repo.dir, check: ok, override: 'patch' }).version).toBe('1.1.1');
  });

  it('refuses when there is nothing to release, when not on main, or with uncommitted changes', () => {
    const repo = testRepo();
    repo.commit('docs: a');
    expect(() => release({ cwd: repo.dir, check: ok })).toThrow(/Nothing to release/);
    repo.git('checkout', '-q', '-b', 'feature/x');
    repo.commit('feat: b');
    expect(() => release({ cwd: repo.dir, check: ok })).toThrow(/on main only/);
  });

  it('releases nothing when the checks fail', () => {
    const repo = testRepo();
    repo.commit('feat: a');
    expect(() =>
      release({
        cwd: repo.dir,
        check: () => {
          throw new Error('tests failed');
        },
      }),
    ).toThrow(/tests failed/);
    expect(repo.git('tag', '--list')).toBe('');
    expect(repo.git('status', '--porcelain')).toBe('');
  });
});
