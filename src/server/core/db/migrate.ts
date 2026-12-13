import { resolve } from 'node:path';
import { runner } from 'node-pg-migrate';
import { connectionConfig } from './password.ts';

const root = resolve(import.meta.dirname, '..', '..', '..', '..').split('\\').join('/');

/**
 * Migrations live with the module that owns the tables, as SQL files with "-- Up Migration" and
 * "-- Down Migration" sections, named <UTC timestamp>_<what>.sql. They run in timestamp order
 * across all modules, whether a module is switched on or not, so switching off keeps the data.
 */
export const MIGRATION_GLOBS = [
  `${root}/src/server/core/db/migrations/*.sql`,
  `${root}/src/server/modules/*/db/migrations/*.sql`,
];

export async function migrate(databaseUrl: string, direction: 'up' | 'down' = 'up', count?: number): Promise<string[]> {
  const ran = await runner({
    databaseUrl: connectionConfig(databaseUrl),
    dir: MIGRATION_GLOBS,
    useGlob: true,
    direction,
    ...(count === undefined ? {} : { count }),
    migrationsTable: 'schema_migrations',
    checkOrder: true,
    singleTransaction: true,
    log: () => undefined,
  });
  return ran.map((m) => m.name);
}
