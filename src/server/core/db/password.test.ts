import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { connectionConfig } from './password.ts';

const original = process.env['PGPASSFILE'];
afterEach(() => {
  if (original === undefined) delete process.env['PGPASSFILE'];
  else process.env['PGPASSFILE'] = original;
});

describe('NFR-DEP-005: server secrets stay on the server', () => {
  it('reads the database password from the password file, not from settings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-pgpass-'));
    const file = join(dir, 'pgpass');
    writeFileSync(file, 'localhost:5432:app_db:app_user:from-file\n', { mode: 0o600 });
    process.env['PGPASSFILE'] = file;
    const config = connectionConfig('postgres://app_user@localhost:5432/app_db');
    expect(config).toMatchObject({ host: 'localhost', port: 5432, database: 'app_db', user: 'app_user' });
    // No connection string: the driver would let its missing password override the function.
    expect(config.connectionString).toBeUndefined();
    expect(await config.password?.()).toBe('from-file');
  });

  it('makes the driver use the password file through the app, not its deprecated lookup', () => {
    const client = new pg.Client(connectionConfig('postgres://app_user@localhost:5432/app_db'));
    expect(typeof (client as unknown as { password: unknown }).password).toBe('function');
  });

  it('keeps a password given in the URL (local development)', () => {
    expect(connectionConfig('postgres://u:p@localhost/db').password).toBeUndefined();
  });
});
