import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeVersion, readVersion, VERSION_PATTERN } from './version.ts';

const root = resolve(import.meta.dirname, '..', '..', '..');

describe('NFR-REL-001: versions are x.y.z-hash', () => {
  it('combines the package version with the first 7 characters of the commit', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const version = computeVersion(root);
    expect(version).toMatch(VERSION_PATTERN);
    expect(version).toBe(`${pkg.version}-${head.slice(0, 7)}`);
  });

  it('uses the version fixed at build time when there is one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-version-'));
    mkdirSync(join(dir, 'dist'));
    writeFileSync(join(dir, 'dist', 'build-info.json'), JSON.stringify({ version: '1.2.3-abcdef0' }));
    expect(readVersion(dir)).toBe('1.2.3-abcdef0');
  });

  it('refuses a malformed build version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-version-'));
    mkdirSync(join(dir, 'dist'));
    writeFileSync(join(dir, 'dist', 'build-info.json'), JSON.stringify({ version: '1.2' }));
    expect(() => readVersion(dir)).toThrow(/Invalid version/);
  });
});
