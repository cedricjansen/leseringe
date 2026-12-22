import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { Ring } from '../regions.ts';
import { dropCover } from './covers.ts';
import { SAME_BOOK } from './pages.ts';

interface Person {
  readonly id: string;
  readonly displayName: string;
}

/** FR-LIST-001: a book someone wants to read, as people sharing a group with them see it. */
export interface ListedBook {
  readonly id: string;
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  readonly ring: Ring | null;
  readonly country: string | null;
  readonly pages: number | null;
}

/** An entry as its owner sees it. */
export interface ListEntry extends ListedBook {
  /** FR-LIST-003: only ever sent to the owner. */
  readonly note: string | null;
  /** FR-LIST-002: whose book it was, while they share a group with the owner. */
  readonly from: Person | null;
  /** FR-LIST-008: who else wants to read the same book. */
  readonly also: readonly Person[];
  /** FR-LIST-005: ticked off, without counting for a ring. */
  readonly readAt: string | null;
}

export interface NewEntry extends Omit<ListedBook, 'id'> {
  readonly note: string | null;
  readonly fromUser: string | null;
}

/** The most entries a list holds. */
export const LIST_LIMIT = 500;

interface Row {
  id: string;
  title: string;
  author: string | null;
  cover_url: string | null;
  isbn: string | null;
  ring: Ring | null;
  country: string | null;
  pages: number | null;
}

const toListed = (row: Row): ListedBook => ({
  id: row.id,
  title: row.title,
  author: row.author,
  coverUrl: row.cover_url,
  isbn: row.isbn,
  ring: row.ring,
  country: row.country,
  pages: row.pages,
});

/** FR-LIST-001: one's own list, newest first. Other people show only if they are among `visible` (FR-GROUP-003). */
export async function ownList(db: Queryable, userId: string, visible: readonly string[]): Promise<ListEntry[]> {
  if (!isUuid(userId)) return [];
  const { rows } = await db.query<Row & { note: string | null; read_at: Date | null; from: Person | null; also: Person[] }>(
    `SELECT x.id, x.title, x.author, x.cover_url, x.isbn, x.ring, x.country, x.pages, x.note, x.read_at,
            (SELECT jsonb_build_object('id', u.id, 'displayName', u.display_name)
               FROM users u WHERE u.id = x.from_user AND u.id = ANY($2::uuid[])) AS "from",
            (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'displayName', u.display_name) ORDER BY u.display_name, u.id), '[]')
               FROM users u
              WHERE u.id = ANY($2::uuid[]) AND u.id <> x.user_id
                AND EXISTS (SELECT 1 FROM reading_list b WHERE b.user_id = u.id AND b.read_at IS NULL AND ${SAME_BOOK})) AS also
       FROM reading_list x
      WHERE x.user_id = $1
      ORDER BY x.position DESC`,
    [userId, visible.filter(isUuid)],
  );
  return rows.map((row) => ({ ...toListed(row), note: row.note, from: row.from, also: row.also, readAt: row.read_at?.toISOString() ?? null }));
}

/** FR-LIST-008: someone's list for others: what is still to be read, without notes or origins. */
export async function sharedList(db: Queryable, userId: string): Promise<ListedBook[]> {
  if (!isUuid(userId)) return [];
  const { rows } = await db.query<Row>(
    `SELECT id, title, author, cover_url, isbn, ring, country, pages FROM reading_list
      WHERE user_id = $1 AND read_at IS NULL ORDER BY position DESC`,
    [userId],
  );
  return rows.map(toListed);
}

/** FR-LIST-008: who among `people` wants to read this book. */
export async function wantedBy(db: Queryable, book: { readonly title: string; readonly author: string | null; readonly isbn: string | null }, people: readonly string[]): Promise<Person[]> {
  const { rows } = await db.query<{ id: string; display_name: string }>(
    `SELECT DISTINCT u.id, u.display_name
       FROM (SELECT $1::text AS title, $2::text AS author, $3::text AS isbn) x
       JOIN reading_list b ON ${SAME_BOOK}
       JOIN users u ON u.id = b.user_id
      WHERE b.user_id = ANY($4::uuid[]) AND b.read_at IS NULL
      ORDER BY u.display_name, u.id`,
    [book.title, book.author, book.isbn, people.filter(isUuid)],
  );
  return rows.map((row) => ({ id: row.id, displayName: row.display_name }));
}

/** FR-LIST-002, FR-LIST-003: puts a book on the list. The same book twice stays one entry; "full" at the limit. */
export async function addToList(db: Queryable, userId: string, entry: NewEntry): Promise<{ id: string; added: boolean } | 'full'> {
  const named = [userId, entry.title, entry.author, entry.isbn];
  const { rows: there } = await db.query<{ id: string }>(
    `SELECT b.id FROM (SELECT $2::text AS title, $3::text AS author, $4::text AS isbn) x JOIN reading_list b ON ${SAME_BOOK}
      WHERE b.user_id = $1 AND b.read_at IS NULL LIMIT 1`,
    named,
  );
  if (there[0]) return { id: there[0].id, added: false };
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO reading_list (user_id, title, author, isbn, cover_url, ring, country, pages, note, from_user)
     SELECT $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid
      WHERE (SELECT count(*) FROM reading_list WHERE user_id = $1::uuid) < $11::int
     RETURNING id`,
    [...named, entry.coverUrl, entry.ring, entry.country, entry.pages, entry.note, entry.fromUser, LIST_LIMIT],
  );
  return rows[0] ? { id: rows[0].id, added: true } : 'full';
}

/** FR-LIST-003: the note of one's own entry. False if it is not the user's. */
export async function setNote(db: Queryable, userId: string, entryId: string, note: string | null): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(entryId)) return false;
  const { rowCount } = await db.query('UPDATE reading_list SET note = $3 WHERE id = $1 AND user_id = $2', [entryId, userId, note]);
  return rowCount === 1;
}

/** FR-LIST-005: ticked off, or back on the list. */
export async function tickOff(db: Queryable, userId: string, entryId: string, read: boolean): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(entryId)) return false;
  const { rowCount } = await db.query('UPDATE reading_list SET read_at = CASE WHEN $3::boolean THEN now() END WHERE id = $1 AND user_id = $2', [entryId, userId, read]);
  return rowCount === 1;
}

export async function removeFromList(db: Queryable, userId: string, entryId: string): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(entryId)) return false;
  const { rows } = await db.query<{ cover_url: string | null }>('DELETE FROM reading_list WHERE id = $1 AND user_id = $2 RETURNING cover_url', [entryId, userId]);
  await dropCover(db, rows[0]?.cover_url);
  return rows.length === 1;
}

/** FR-LIST-004: a book was started: it leaves the list, also when its title was changed while starting it. */
export async function takeStarted(
  db: Queryable,
  userId: string,
  book: { readonly title: string; readonly author: string | null; readonly isbn: string | null },
  entryId: string | null,
): Promise<void> {
  const { rows } = await db.query<{ cover_url: string | null }>(
    `DELETE FROM reading_list b USING (SELECT $2::text AS title, $3::text AS author, $4::text AS isbn) x
      WHERE b.user_id = $1 AND (b.id = $5::uuid OR (b.read_at IS NULL AND ${SAME_BOOK})) RETURNING b.cover_url`,
    [userId, book.title, book.author, book.isbn, entryId],
  );
  for (const row of rows) await dropCover(db, row.cover_url);
}
