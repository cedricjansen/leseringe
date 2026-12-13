import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

interface Manifest {
  engines?: { node?: string };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Lists every way the project's dependencies are not pinned exactly (NFR-CFG-006). */
export function pinProblems(root: string): string[] {
  const problems: string[] = [];
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Manifest;
  for (const field of ['dependencies', 'devDependencies'] as const) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (!EXACT.test(range)) problems.push(`${field}.${name} is "${range}", not an exact version`);
    }
  }
  const lockPath = join(root, 'package-lock.json');
  if (!existsSync(lockPath)) {
    problems.push('package-lock.json is missing');
  } else {
    const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as { packages?: Record<string, { version?: string }> };
    for (const field of ['dependencies', 'devDependencies'] as const) {
      for (const [name, version] of Object.entries(pkg[field] ?? {})) {
        const locked = lock.packages?.[`node_modules/${name}`]?.version;
        if (locked !== version) problems.push(`package-lock.json has ${name}@${String(locked)}, package.json ${version}`);
      }
    }
  }
  const nodeVersionPath = join(root, '.node-version');
  const nodeVersion = existsSync(nodeVersionPath) ? readFileSync(nodeVersionPath, 'utf8').trim() : undefined;
  if (!nodeVersion || !EXACT.test(nodeVersion)) problems.push('.node-version must hold an exact Node.js version');
  else if (pkg.engines?.node !== nodeVersion) problems.push(`engines.node must be ${nodeVersion}, as in .node-version`);
  const npmrcPath = join(root, '.npmrc');
  if (!existsSync(npmrcPath) || !/^save-exact=true$/m.test(readFileSync(npmrcPath, 'utf8'))) {
    problems.push('.npmrc must set save-exact=true');
  }
  return problems;
}

if (import.meta.main) {
  const problems = pinProblems(resolve(import.meta.dirname, '..'));
  if (problems.length > 0) {
    console.error(`Dependencies are not pinned:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('All dependencies are pinned to exact versions.');
}
