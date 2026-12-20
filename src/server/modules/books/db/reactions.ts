import { MILESTONES, MILESTONES_OF_OWNER, type MilestoneKind } from './milestones.ts';
import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';

/** A board entry: a book's start or its finish. */
/** FR-BOARD-003, FR-BOARD-008: an entry is a start, a finish or a milestone of a book. */
export type EntryKind = 'started' | 'finished' | MilestoneKind;
export const ENTRY_KINDS = ['started', 'finished', ...MILESTONES] as const;

/** FR-BOARD-002, FR-BOARD-004: one emoji on an entry, with the people the viewer may see. */
export interface Reaction {
  readonly emoji: string;
  readonly count: number;
  /** The viewer reacted with it; tapping it again removes it. */
  readonly mine: boolean;
  readonly people: readonly { readonly id: string; readonly displayName: string }[];
}

/** The entry's owner and book title, if the entry exists: any book has a start, only a finished book a finish. */
export async function entryOf(db: Queryable, bookId: string, kind: EntryKind): Promise<{ owner: string; title: string } | undefined> {
  if (!isUuid(bookId)) return undefined;
  // FR-BOARD-008: a milestone exists while the book still causes it.
  const { rows } = await db.query<{ user_id: string; title: string }>(
    `WITH ${MILESTONES_OF_OWNER}
     SELECT user_id, title FROM books
      WHERE id = $1
        AND CASE $2 WHEN 'started' THEN true
                    WHEN 'finished' THEN status = 'finished'
                    WHEN 'ring' THEN EXISTS (SELECT 1 FROM ring_milestones WHERE id = $1)
                    ELSE EXISTS (SELECT 1 FROM rings_all WHERE id = $1) END`,
    [bookId, kind],
  );
  const row = rows[0];
  return row ? { owner: row.user_id, title: row.title } : undefined;
}

/** The entry's owner, if the entry exists. */
export async function entryOwner(db: Queryable, bookId: string, kind: EntryKind): Promise<string | undefined> {
  return (await entryOf(db, bookId, kind))?.owner;
}

/** Adds a reaction; adding one again changes nothing. "full" when the person has `max` on this entry. */
export async function addReaction(
  db: Queryable,
  reaction: { readonly bookId: string; readonly kind: EntryKind; readonly userId: string; readonly emoji: string },
  max: number,
): Promise<'added' | 'full'> {
  const values = [reaction.bookId, reaction.kind, reaction.userId, reaction.emoji];
  const added = await db.query(
    `INSERT INTO reactions (book_id, kind, user_id, emoji)
     SELECT $1, $2, $3, $4
      WHERE (SELECT count(*) FROM reactions WHERE book_id = $1 AND kind = $2 AND user_id = $3) < $5
     ON CONFLICT DO NOTHING RETURNING 1`,
    [...values, max],
  );
  if (added.rows.length > 0) return 'added';
  const existing = await db.query(`SELECT 1 FROM reactions WHERE book_id = $1 AND kind = $2 AND user_id = $3 AND emoji = $4`, values);
  return existing.rows.length > 0 ? 'added' : 'full';
}

/** FR-BOARD-002: removes one's own reaction. */
export async function removeReaction(
  db: Queryable,
  reaction: { readonly bookId: string; readonly kind: EntryKind; readonly userId: string; readonly emoji: string },
): Promise<void> {
  await db.query(`DELETE FROM reactions WHERE book_id = $1 AND kind = $2 AND user_id = $3 AND emoji = $4`, [
    reaction.bookId,
    reaction.kind,
    reaction.userId,
    reaction.emoji,
  ]);
}

/**
 * FR-BOARD-004: the reactions on the given entries, counting and naming only `visible` people
 * (those sharing a group with the viewer, and the viewer). Emojis in the order first used.
 * Keyed by `<bookId>-<kind>`, as board entries are.
 */
export async function reactionsOf(
  db: Queryable,
  entries: readonly { readonly bookId: string; readonly kind: EntryKind }[],
  viewerId: string,
  visible: readonly string[],
): Promise<Map<string, Reaction[]>> {
  const found = new Map<string, Reaction[]>();
  const wanted = entries.filter((e) => isUuid(e.bookId));
  const people = visible.filter(isUuid);
  if (wanted.length === 0 || people.length === 0) return found;
  const { rows } = await db.query<{ book_id: string; kind: EntryKind; emoji: string; user_id: string; display_name: string }>(
    `SELECT r.book_id, r.kind, r.emoji, r.user_id, u.display_name
       FROM reactions r
       JOIN unnest($1::uuid[], $2::text[]) AS e (book_id, kind) ON e.book_id = r.book_id AND e.kind = r.kind
       JOIN users u ON u.id = r.user_id
      WHERE r.user_id = ANY($3::uuid[])
      ORDER BY r.created_at, r.user_id`,
    [wanted.map((e) => e.bookId), wanted.map((e) => e.kind), people],
  );
  const building = new Map<string, Map<string, { mine: boolean; people: { id: string; displayName: string }[] }>>();
  for (const row of rows) {
    const key = `${row.book_id}-${row.kind}`;
    const emojis = building.get(key) ?? new Map<string, { mine: boolean; people: { id: string; displayName: string }[] }>();
    building.set(key, emojis);
    const entry = emojis.get(row.emoji) ?? { mine: false, people: [] };
    emojis.set(row.emoji, entry);
    entry.people.push({ id: row.user_id, displayName: row.display_name });
    if (row.user_id === viewerId) entry.mine = true;
  }
  for (const [key, emojis] of building) {
    found.set(
      key,
      [...emojis].map(([emoji, entry]) => ({ emoji, count: entry.people.length, mine: entry.mine, people: entry.people })),
    );
  }
  return found;
}
