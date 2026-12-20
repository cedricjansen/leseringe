import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';

/**
 * FR-BOARD-007: Activity was opened now. Returns when it was opened before (null the first
 * time), which is where "New since your last visit" goes.
 */
export async function markSeen(db: Queryable, userId: string): Promise<string | null> {
  if (!isUuid(userId)) return null;
  const { rows } = await db.query<{ before: string | null }>(
    `WITH old AS (SELECT seen_at FROM board_seen WHERE user_id = $1),
          saved AS (INSERT INTO board_seen (user_id, seen_at) VALUES ($1, now())
                    ON CONFLICT (user_id) DO UPDATE SET seen_at = now() RETURNING 1)
     SELECT to_char((SELECT seen_at FROM old) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS before FROM saved`,
    [userId],
  );
  return rows[0]?.before ?? null;
}

/**
 * FR-BOARD-007: whether someone else among `people` started or finished a book since the person
 * last opened Activity. One's own entries never count.
 */
export async function hasUnseen(db: Queryable, userId: string, people: readonly string[]): Promise<boolean> {
  const others = people.filter((p) => isUuid(p) && p !== userId);
  if (!isUuid(userId) || others.length === 0) return false;
  const { rows } = await db.query(
    `WITH seen AS (SELECT COALESCE((SELECT seen_at FROM board_seen WHERE user_id = $1), '-infinity'::timestamptz) AS at)
     SELECT 1 FROM books b, seen
      WHERE b.user_id = ANY($2::uuid[])
        AND (b.started_at > seen.at OR (b.status = 'finished' AND b.finished_at > seen.at))
      LIMIT 1`,
    [userId, others],
  );
  return rows.length > 0;
}
