import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { Ring } from '../regions.ts';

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
}

const COLUMNS = 'id, title, author, cover_url, ring, country, status, started_at, finished_at';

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
