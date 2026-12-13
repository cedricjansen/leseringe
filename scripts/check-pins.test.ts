import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinProblems } from './check-pins.ts';

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'or-pins-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const good = {
  'package.json': JSON.stringify({ engines: { node: '26.15.0' }, dependencies: { a: '1.2.3' }, devDependencies: { b: '4.5.6-beta.1' } }),
  'package-lock.json': JSON.stringify({ packages: { 'node_modules/a': { version: '1.2.3' }, 'node_modules/b': { version: '4.5.6-beta.1' } } }),
  '.node-version': '26.15.0\n',
  '.npmrc': 'save-exact=true\n',
};

describe('NFR-CFG-006: dependencies are pinned to exact versions', () => {
  it('passes for this repository', () => {
    expect(pinProblems(resolve(import.meta.dirname, '..'))).toEqual([]);
  });

  it('passes for an exactly pinned project', () => {
    expect(pinProblems(project(good))).toEqual([]);
  });

  it.each(['^1.2.3', '~1.2.3', '>=1', '*', 'latest', '1.x', 'github:user/repo', 'file:../a'])('refuses the range %s', (range) => {
    const dir = project({ ...good, 'package.json': JSON.stringify({ engines: { node: '26.15.0' }, dependencies: { a: range } }) });
    expect(pinProblems(dir).join('\n')).toMatch(/not an exact version/);
  });

  it('refuses a missing or different lockfile', () => {
    const { 'package-lock.json': _lock, ...withoutLock } = good;
    expect(pinProblems(project(withoutLock))).toContain('package-lock.json is missing');
    const stale = JSON.stringify({ packages: { 'node_modules/a': { version: '1.2.4' }, 'node_modules/b': { version: '4.5.6-beta.1' } } });
    expect(pinProblems(project({ ...good, 'package-lock.json': stale })).join('\n')).toMatch(/a@1\.2\.4/);
  });

  it('requires the same exact Node.js version in .node-version and engines', () => {
    expect(pinProblems(project({ ...good, '.node-version': '26\n' })).join('\n')).toMatch(/\.node-version/);
    expect(pinProblems(project({ ...good, '.node-version': '26.14.0\n' })).join('\n')).toMatch(/engines\.node/);
  });

  it('requires save-exact so new dependencies are pinned', () => {
    expect(pinProblems(project({ ...good, '.npmrc': '' })).join('\n')).toMatch(/save-exact/);
  });
});
