import { randomBytes } from 'node:crypto';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrate } from '../src/server/core/db/migrate.ts';

/** Local test PostgreSQL from compose.yaml (npm run db:up). Override with TEST_DATABASE_URL. */
const adminUrl = process.env['TEST_DATABASE_URL'] ?? 'postgres://postgres@127.0.0.1:55432/postgres';

async function admin(sql: string): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: adminUrl });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(`Cannot reach the test database at ${new URL(adminUrl).host}. Start it with: npm run db:up`, { cause: error });
  }
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Creates one migrated template database per run; each test file copies it. All are dropped afterwards. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const prefix = `or_test_${randomBytes(4).toString('hex')}`;
  await admin(`CREATE DATABASE ${prefix}`);
  const url = new URL(adminUrl);
  url.pathname = `/${prefix}`;
  await migrate(url.toString());
  project.provide('adminDatabaseUrl', adminUrl);
  project.provide('templateDatabase', prefix);

  return async () => {
    const result = await admin(`SELECT datname FROM pg_database WHERE datname LIKE '${prefix}%'`);
    for (const row of result.rows as { datname: string }[]) {
      if (/^[a-z0-9_]+$/.test(row.datname)) await admin(`DROP DATABASE IF EXISTS "${row.datname}" WITH (FORCE)`);
    }
  };
}
