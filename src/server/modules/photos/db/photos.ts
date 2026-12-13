import { randomBytes } from 'node:crypto';
import type { Queryable } from '../../../core/db/pool.ts';
import { isUuid } from '../../../core/db/ids.ts';

/** FR-PROF-002: stores a person's photo (already re-encoded); returns its new version. */
export async function savePhoto(db: Queryable, userId: string, image: Buffer): Promise<string> {
  const version = randomBytes(6).toString('hex');
  await db.query(
    `INSERT INTO photos (user_id, image, version) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET image = EXCLUDED.image, version = EXCLUDED.version, updated_at = now()`,
    [userId, image, version],
  );
  return version;
}

export async function removePhoto(db: Queryable, userId: string): Promise<boolean> {
  if (!isUuid(userId)) return false;
  const { rowCount } = await db.query('DELETE FROM photos WHERE user_id = $1', [userId]);
  return rowCount === 1;
}

export async function photoOf(db: Queryable, userId: string): Promise<{ image: Buffer; version: string } | undefined> {
  if (!isUuid(userId)) return undefined;
  const { rows } = await db.query<{ image: Buffer; version: string }>('SELECT image, version FROM photos WHERE user_id = $1', [userId]);
  return rows[0];
}

/** The photo versions of the given people who have one. */
export async function photoVersions(db: Queryable, userIds: readonly string[]): Promise<Record<string, string>> {
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return {};
  const { rows } = await db.query<{ user_id: string; version: string }>('SELECT user_id, version FROM photos WHERE user_id = ANY($1::uuid[])', [ids]);
  return Object.fromEntries(rows.map((row) => [row.user_id, row.version]));
}
