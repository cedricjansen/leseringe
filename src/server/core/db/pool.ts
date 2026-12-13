import pg from 'pg';
import { connectionConfig } from './password.ts';

export type Pool = pg.Pool;
/** A pool or a client inside a transaction. Repositories accept either. */
export type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

export function createPool(connectionString: string): Pool {
  return new pg.Pool({ ...connectionConfig(connectionString), max: 10, idleTimeoutMillis: 30_000 });
}

/** Runs fn in one transaction: committed if it returns, rolled back if it throws. */
export async function withTransaction<T>(pool: Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** True for a PostgreSQL error with this SQLSTATE and, if given, this constraint name. */
export function isDbError(error: unknown, code: string, constraint?: string): boolean {
  if (!(error instanceof pg.DatabaseError)) return false;
  return error.code === code && (constraint === undefined || error.constraint === constraint);
}

export const UNIQUE_VIOLATION = '23505';
export const CHECK_VIOLATION = '23514';
export const FOREIGN_KEY_VIOLATION = '23503';
