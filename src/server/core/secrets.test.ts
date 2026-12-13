import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSecret } from './secrets.ts';

describe('NFR-CFG-004: secrets come from secret files or environment variables', () => {
  it('reads a credential that systemd decrypted for the service', () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-creds-'));
    writeFileSync(join(dir, 'AUTH_SECRET'), 'from-credential');
    expect(readSecret('AUTH_SECRET', { CREDENTIALS_DIRECTORY: dir, AUTH_SECRET: 'from-env' })).toBe('from-credential');
  });

  it('falls back to the environment in development', () => {
    expect(readSecret('AUTH_SECRET', { AUTH_SECRET: 'dev' })).toBe('dev');
    expect(readSecret('AUTH_SECRET', {})).toBeUndefined();
  });
});
