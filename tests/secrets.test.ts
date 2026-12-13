import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

/** Runs the secret scan exactly as `npm run scan:secrets` does, in another folder. */
function scan(dir: string) {
  return spawnSync(
    process.execPath,
    [
      join(root, 'node_modules', 'secretlint', 'bin', 'secretlint.js'),
      '--secretlintrc',
      join(root, '.secretlintrc.json'),
      '--secretlintignore',
      join(root, '.secretlintignore'),
      '--maskSecrets',
      '**/*',
    ],
    { cwd: dir, encoding: 'utf8' },
  );
}

/** A real private key, made at test time so the repository holds none. */
function privateKey(): string {
  return generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
}

function folderWithConfig(yaml: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'or-secrets-'));
  mkdirSync(join(dir, 'config'));
  writeFileSync(join(dir, 'config', 'app.yaml'), yaml);
  writeFileSync(join(dir, 'README.md'), '# test\n');
  return dir;
}

describe('NFR-SEC-021 / NFR-CFG-004: the secret scan', () => {
  it('passes a clean configuration file', () => {
    const result = scan(folderWithConfig('modules:\n  system: { enabled: true }\n'));
    expect(result.stderr + result.stdout).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails on a secret in config/app.yaml', () => {
    const indented = privateKey().trimEnd().split('\n').map((l) => `    ${l}`).join('\n');
    const result = scan(folderWithConfig(`modules:\n  system: { enabled: true }\nkey: |\n${indented}\n`));
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/config[\\/]app\.yaml/);
  });

  it('fails on a secret in source code', () => {
    const dir = folderWithConfig('modules: {}\n');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src', 'key.ts'), `export const key = \`${privateKey()}\`;\n`);
    const result = scan(dir);
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/key\.ts/);
  });
});
