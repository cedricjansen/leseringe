import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { Ring } from '../regions.ts';
import { seasonOf } from '../seasons.ts';

export interface Book {
  readonly id: string;
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: Ring;
  readonly country: string | null;
  readonly status: 'started' | 'finished';
  readonly startedAt: string;
  readonly finishedAt: string | null;
  /** FR-BOOK-006: 1 to 5 stars, only once finished. */
  readonly rating: number | null;
  readonly review: string | null;
  /** FR-SEASON-002: the season a finished book counts for. */
  readonly season: number | null;
}

interface BookRow {
  id: string;
  title: string;
  author: string | null;
  cover_url: string | null;
  ring: Ring;
  country: string | null;
  status: 'started' | 'finished';
  started_at: Date;
  finished_at: Date | null;
  rating: number | null;
  review: string | null;
}

const COLUMNS = 'id, title, author, cover_url, ring, country, status, started_at, finished_at, rating, review';

const toBook = (row: BookRow): Book => ({
  id: row.id,
  title: row.title,
  author: row.author,
  coverUrl: row.cover_url,
  ring: row.ring,
  country: row.country,
  status: row.status,
  startedAt: row.started_at.toISOString(),
  finishedAt: row.finished_at?.toISOString() ?? null,
  rating: row.rating,
  review: row.review,
  season: row.finished_at ? seasonOf(row.finished_at) : null,
});

export interface NewBook {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: Ring;
  readonly country: string | null;
}

/** FR-BOOK-001: a book the user starts reading now. Values are checked by the route. */
export async function startBook(db: Queryable, userId: string, book: NewBook): Promise<Book> {
  const { rows } = await db.query<BookRow>(
    `INSERT INTO books (user_id, title, author, cover_url, ring, country) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
    [userId, book.title, book.author, book.coverUrl, book.ring, book.country],
  );
  const row = rows[0];
  if (!row) throw new Error('Book not saved.');
  return toBook(row);
}

/** FR-BOOK-005, FR-BOOK-007: the user's books, newest first, whatever group they are seen from. */
export async function booksOf(db: Queryable, userId: string): Promise<Book[]> {
  if (!isUuid(userId)) return [];
  const { rows } = await db.query<BookRow>(`SELECT ${COLUMNS} FROM books WHERE user_id = $1 ORDER BY started_at DESC, id`, [userId]);
  return rows.map(toBook);
}

/** FR-BOOK-008: one of the user's own books; another reader's book is not found. */
export async function ownBook(db: Queryable, userId: string, bookId: string): Promise<Book | undefined> {
  if (!isUuid(userId) || !isUuid(bookId)) return undefined;
  const { rows } = await db.query<BookRow>(`SELECT ${COLUMNS} FROM books WHERE id = $1 AND user_id = $2`, [bookId, userId]);
  return rows[0] ? toBook(rows[0]) : undefined;
}

/** FR-BOOK-004, FR-BOOK-006: finished now, with stars and review if given. Undefined if not a started book of the user. */
export async function finishBook(
  db: Queryable,
  userId: string,
  bookId: string,
  finish: { readonly rating: number | null; readonly review: string | null },
): Promise<Book | undefined> {
  if (!isUuid(userId) || !isUuid(bookId)) return undefined;
  const { rows } = await db.query<BookRow>(
    `UPDATE books SET status = 'finished', finished_at = now(), rating = $3, review = $4, updated_at = now()
      WHERE id = $1 AND user_id = $2 AND status = 'started' RETURNING ${COLUMNS}`,
    [bookId, userId, finish.rating, finish.review],
  );
  return rows[0] ? toBook(rows[0]) : undefined;
}

/** FR-BOOK-008: back to "started"; rating and review go with the finish. */
export async function unfinishBook(db: Queryable, userId: string, bookId: string): Promise<Book | undefined> {
  if (!isUuid(userId) || !isUuid(bookId)) return undefined;
  const { rows } = await db.query<BookRow>(
    `UPDATE books SET status = 'started', finished_at = NULL, rating = NULL, review = NULL, updated_at = now()
      WHERE id = $1 AND user_id = $2 AND status = 'finished' RETURNING ${COLUMNS}`,
    [bookId, userId],
  );
  return rows[0] ? toBook(rows[0]) : undefined;
}

export interface BookChanges {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: Ring;
  readonly country: string | null;
  readonly rating: number | null;
  readonly review: string | null;
}

/** FR-BOOK-008: the book as edited. Values are checked by the route; the database refuses a rating on a started book. */
export async function editBook(db: Queryable, userId: string, bookId: string, book: BookChanges): Promise<Book | undefined> {
  if (!isUuid(userId) || !isUuid(bookId)) return undefined;
  const { rows } = await db.query<BookRow>(
    `UPDATE books SET title = $3, author = $4, cover_url = $5, ring = $6, country = $7, rating = $8, review = $9, updated_at = now()
      WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [bookId, userId, book.title, book.author, book.coverUrl, book.ring, book.country, book.rating, book.review],
  );
  return rows[0] ? toBook(rows[0]) : undefined;
}

/** FR-BOOK-008: gone for good. False if it was not the user's book. */
export async function deleteBook(db: Queryable, userId: string, bookId: string): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(bookId)) return false;
  const { rowCount } = await db.query('DELETE FROM books WHERE id = $1 AND user_id = $2', [bookId, userId]);
  return rowCount === 1;
}

/**
 * FR-RING-002, FR-SEASON-002: the rings a user has filled in a season: those with a book
 * finished in it. More books for a ring stay in the history (FR-RING-004).
 * The season rule is the one in seasons.ts, here in SQL.
 */
export async function filledRings(db: Queryable, userIds: readonly string[], season: number): Promise<Map<string, Ring[]>> {
  const ids = userIds.filter(isUuid);
  const filled = new Map<string, Ring[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return filled;
  const { rows } = await db.query<{ user_id: string; ring: Ring }>(
    `SELECT DISTINCT user_id, ring FROM books
      WHERE user_id = ANY($1::uuid[]) AND status = 'finished'
        AND GREATEST(2027, EXTRACT(YEAR FROM finished_at AT TIME ZONE 'Europe/Berlin')::int) = $2`,
    [ids, season],
  );
  for (const row of rows) filled.get(row.user_id)?.push(row.ring);
  return filled;
}

/** FR-PROF-001: books being read, and the books finished in a season, newest first. */
export async function profileBooks(db: Queryable, userId: string, season: number): Promise<{ reading: Book[]; finished: Book[] }> {
  if (!isUuid(userId)) return { reading: [], finished: [] };
  const { rows } = await db.query<BookRow>(
    `SELECT ${COLUMNS} FROM books
      WHERE user_id = $1
        AND (status = 'started'
             OR GREATEST(2027, EXTRACT(YEAR FROM finished_at AT TIME ZONE 'Europe/Berlin')::int) = $2)
      ORDER BY coalesce(finished_at, started_at) DESC, id`,
    [userId, season],
  );
  const books = rows.map(toBook);
  return { reading: books.filter((b) => b.status === 'started'), finished: books.filter((b) => b.status === 'finished') };
}
