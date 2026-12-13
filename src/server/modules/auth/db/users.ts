import { isUuid } from '../../../core/db/ids.ts';
import { withTransaction, type Pool, type Queryable } from '../../../core/db/pool.ts';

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

/** What the app shows of the signed-in user. */
export interface Profile {
  readonly id: string;
  readonly displayName: string;
  readonly language: string | null;
}

export async function findProfile(db: Queryable, id: string): Promise<Profile | undefined> {
  if (!isUuid(id)) return undefined;
  const result = await db.query<{ id: string; display_name: string; language: string | null }>(
    'SELECT id, display_name, language FROM users WHERE id = $1',
    [id],
  );
  const row = result.rows[0];
  return row ? { id: row.id, displayName: row.display_name, language: row.language } : undefined;
}

/** Whether an account exists for this keyed hash of an address (NFR-SEC-017). */
export async function hasAccount(db: Queryable, emailLookup: string): Promise<boolean> {
  const result = await db.query('SELECT 1 FROM users WHERE email_lookup = $1', [emailLookup]);
  return result.rowCount === 1;
}

/** NFR-I18N-002: the language is saved per user. */
export async function setLanguage(db: Queryable, id: string, language: string): Promise<void> {
  await db.query('UPDATE users SET language = $2, updated_at = now() WHERE id = $1', [id, language]);
}

export async function deleteUser(db: Queryable, id: string): Promise<void> {
  await db.query('DELETE FROM users WHERE id = $1', [id]);
}

/** For an address's keyed hash: undefined if it has no account, else the account's language. */
export async function accountLanguage(db: Queryable, emailLookup: string): Promise<string | null | undefined> {
  const result = await db.query<{ language: string | null }>('SELECT language FROM users WHERE email_lookup = $1', [emailLookup]);
  return result.rows[0] ? result.rows[0].language : undefined;
}

/** The encrypted address of a user (NFR-SEC-017), to be decrypted with EMAIL_KEY. */
export async function encryptedEmailOf(db: Queryable, id: string): Promise<string | undefined> {
  if (!isUuid(id)) return undefined;
  const result = await db.query<{ email_encrypted: string | null }>('SELECT email_encrypted FROM users WHERE id = $1', [id]);
  return result.rows[0]?.email_encrypted ?? undefined;
}

/** FR-ACC-003: the name is cleaned by the route (1 to 40 characters). */
export async function setDisplayName(db: Queryable, id: string, displayName: string): Promise<void> {
  await db.query('UPDATE users SET display_name = $2, updated_at = now() WHERE id = $1', [id, displayName]);
}

/** A passkey as its owner sees it in the account settings (FR-ACC-005). */
export interface PasskeySummary {
  readonly id: string;
  readonly name: string | null;
  readonly createdAt: string;
}

/** The ways a user can sign in: password, Google, passkeys (FR-ACC-004, FR-ACC-005). */
export async function signInMethods(db: Queryable, id: string): Promise<{ password: boolean; google: boolean; passkeys: PasskeySummary[] }> {
  const accounts = await db.query<{ provider_id: string }>('SELECT provider_id FROM auth_accounts WHERE user_id = $1', [id]);
  const passkeys = await db.query<{ id: string; name: string | null; created_at: Date }>(
    'SELECT id, name, created_at FROM passkeys WHERE user_id = $1 ORDER BY created_at, id',
    [id],
  );
  const providers = accounts.rows.map((r) => r.provider_id);
  return {
    password: providers.includes('credential'),
    google: providers.includes('google'),
    passkeys: passkeys.rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at.toISOString() })),
  };
}

/**
 * FR-ACC-005: removes one of the user's own passkeys, unless it is their last way to sign in.
 * The user's row is locked, so two removals at once cannot both pass the check.
 */
export async function removePasskey(pool: Pool, userId: string, passkeyId: string): Promise<'removed' | 'not_found' | 'last_method'> {
  if (!isUuid(userId) || !isUuid(passkeyId)) return 'not_found';
  return withTransaction(pool, async (tx) => {
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const own = await tx.query('SELECT 1 FROM passkeys WHERE id = $1 AND user_id = $2', [passkeyId, userId]);
    if (own.rowCount !== 1) return 'not_found';
    const others = await tx.query<{ n: string }>(
      `SELECT (SELECT count(*) FROM auth_accounts WHERE user_id = $1)
            + (SELECT count(*) FROM passkeys WHERE user_id = $1 AND id <> $2) AS n`,
      [userId, passkeyId],
    );
    if (Number(others.rows[0]?.n ?? 0) === 0) return 'last_method';
    await tx.query('DELETE FROM passkeys WHERE id = $1 AND user_id = $2', [passkeyId, userId]);
    return 'removed';
  });
}
