import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveProductionRelease, resolveStagingRef } from './refs.ts';
import { release } from './release.ts';
import { testRepo } from './test-repo.ts';

function released() {
  const repo = testRepo();
  repo.commit('feat: a');
  const first = release({ cwd: repo.dir, check: () => undefined });
  repo.commit('fix: b');
  const second = release({ cwd: repo.dir, check: () => undefined });
  return { repo, first, second };
}

describe('NFR-DEP-002: production only receives released versions from main', () => {
  it('takes the latest release by default', () => {
    const { repo, second } = released();
    expect(resolveProductionRelease(repo.dir)).toMatchObject({ label: second.tag, version: second.tag.slice(1) });
  });

  it('takes a named earlier release', () => {
    const { repo, first } = released();
    expect(resolveProductionRelease(repo.dir, first.tag).version).toBe(first.tag.slice(1));
  });

  it('refuses branches, commits and other names', () => {
    const { repo } = released();
    const head = repo.git('rev-parse', 'HEAD');
    for (const ref of ['main', head, head.slice(0, 7), 'v1.0.0', 'latest']) {
      expect(() => resolveProductionRelease(repo.dir, ref)).toThrow(/not a release tag/);
    }
  });

  it('refuses a release tag that is not on main', () => {
    const { repo } = released();
    repo.git('checkout', '-q', '-b', 'feature/x');
    repo.commit('feat: unreleased');
    const commit = repo.git('rev-parse', 'HEAD');
    const tag = `v9.9.9-${commit.slice(0, 7)}`;
    repo.git('tag', '-a', tag, '-m', 'fake');
    expect(() => resolveProductionRelease(repo.dir, tag)).toThrow(/not on main|does not say/);
  });

  it('refuses a tag whose hash does not match its commit, and lightweight tags', () => {
    const { repo, first } = released();
    repo.git('tag', '-a', 'v1.0.0-0000000', '-m', 'wrong hash', first.tag);
    expect(() => resolveProductionRelease(repo.dir, 'v1.0.0-0000000')).toThrow(/does not point at/);
    const head = repo.git('rev-parse', 'HEAD').slice(0, 7);
    repo.git('tag', `v5.0.0-${head}`);
    expect(() => resolveProductionRelease(repo.dir, `v5.0.0-${head}`)).toThrow(/not a release tag made by npm run release/);
  });

  it('refuses when there is no release yet', () => {
    const repo = testRepo();
    expect(() => resolveProductionRelease(repo.dir)).toThrow(/no release yet/);
  });
});

describe('NFR-DEP-006: staging takes any committed branch', () => {
  it('takes the checked-out commit of a feature branch', () => {
    const repo = testRepo();
    repo.git('checkout', '-q', '-b', 'feature/T99-try');
    repo.commit('feat: try');
    const head = repo.git('rev-parse', 'HEAD');
    expect(resolveStagingRef(repo.dir)).toEqual({ commit: head, version: `0.0.0-${head.slice(0, 7)}`, label: 'feature/T99-try' });
  });

  it('refuses uncommitted changes and unknown names', () => {
    const repo = testRepo();
    writeFileSync(join(repo.dir, 'dirty.txt'), 'x');
    expect(() => resolveStagingRef(repo.dir)).toThrow(/Commit them first/);
    expect(() => resolveStagingRef(repo.dir, 'no-such-branch')).toThrow(/Unknown/);
  });
});
