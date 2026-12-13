import { kyselyAdapter } from '@better-auth/kysely-adapter';
import type { DBAdapter } from 'better-auth/adapters';
import { Kysely, PostgresDialect } from 'kysely';
import type { Pool } from '../../../core/db/pool.ts';
import { hashSessionTokens } from './session-tokens.ts';

/** Better Auth's access to its tables, on the app's own connection pool. */
export function authDatabase(pool: Pool): (options: never) => DBAdapter {
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  return hashSessionTokens(kyselyAdapter(db, { type: 'postgres' }) as (options: never) => DBAdapter);
}
