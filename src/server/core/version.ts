import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const VERSION_PATTERN = /^\d+\.\d+\.\d+-[0-9a-f]{7}$/;

/** x.y.z from package.json plus the first 7 characters of the built commit (NFR-REL-001). */
export function computeVersion(root: string): string {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return `${pkg.version}-${commit.slice(0, 7)}`;
}

export function buildInfoPath(root: string): string {
  return join(root, 'dist', 'build-info.json');
}

/** The version fixed at build time, or, without a build, the version of the checked-out commit. */
export function readVersion(root: string): string {
  const file = buildInfoPath(root);
  if (existsSync(file)) {
    const info = JSON.parse(readFileSync(file, 'utf8')) as { version: string };
    if (VERSION_PATTERN.test(info.version)) return info.version;
    throw new Error(`Invalid version in ${file}.`);
  }
  return computeVersion(root);
}
