import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';

export interface User {
  readonly id: string;
  readonly displayName: string;
  readonly createdAt: Date;
}

interface UserRow {
  id: string;
  display_name: string;
  created_at: Date;
}

const toUser = (row: UserRow): User => ({ id: row.id, displayName: row.display_name, createdAt: row.created_at });

/** Creates a user. The name must already be cleaned: 1 to 40 characters, trimmed. */
export async function createUser(db: Queryable, input: { displayName: string }): Promise<User> {
  const result = await db.query<UserRow>(
    'INSERT INTO users (display_name) VALUES ($1) RETURNING id, display_name, created_at',
    [input.displayName],
  );
  const row = result.rows[0];
  if (!row) throw new Error('INSERT returned no row');
  return toUser(row);
}

export async function findUser(db: Queryable, id: string): Promise<User | undefined> {
  if (!isUuid(id)) return undefined;
  const result = await db.query<UserRow>('SELECT id, display_name, created_at FROM users WHERE id = $1', [id]);
  return result.rows[0] ? toUser(result.rows[0]) : undefined;
}

/** Grants an app-wide role such as app_admin (FR-RBAC-004). Granting twice changes nothing. */
export async function grantAppRole(db: Queryable, userId: string, role: string, grantedBy?: string): Promise<void> {
  await db.query(
    'INSERT INTO user_app_roles (user_id, role, granted_by) VALUES ($1, $2, $3) ON CONFLICT (user_id, role) DO NOTHING',
    [userId, role, grantedBy ?? null],
  );
}

export async function revokeAppRole(db: Queryable, userId: string, role: string): Promise<void> {
  await db.query('DELETE FROM user_app_roles WHERE user_id = $1 AND role = $2', [userId, role]);
}

export async function appRolesOf(db: Queryable, userId: string): Promise<string[]> {
  const result = await db.query<{ role: string }>('SELECT role FROM user_app_roles WHERE user_id = $1 ORDER BY role', [userId]);
  return result.rows.map((r) => r.role);
}

export async function usersWithAppRole(db: Queryable, role: string): Promise<string[]> {
  const result = await db.query<{ user_id: string }>(
    'SELECT user_id FROM user_app_roles WHERE role = $1 ORDER BY granted_at, user_id',
    [role],
  );
  return result.rows.map((r) => r.user_id);
}
