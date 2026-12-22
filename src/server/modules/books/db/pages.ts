import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { Ring } from '../regions.ts';

/**
 * FR-PAGE-007: the same book in SQL: the same ISBN, or the same title and author once case,
 * spaces and punctuation are left out. `b` is the table alias compared with the page's book `x`.
 */
const cleaned = (column: string) => `regexp_replace(lower(coalesce(${column}, '')), '[[:space:][:punct:]]+', '', 'g')`;
export const SAME_BOOK = `((x.isbn IS NOT NULL AND b.isbn = x.isbn)
   OR (${cleaned('b.title')} = ${cleaned('x.title')} AND ${cleaned('b.author')} = ${cleaned('x.author')}))`;

/** FR-PAGE-004: someone who reads or has read the book. */
export interface Reader {
  readonly bookId: string;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly status: 'started' | 'finished';
  readonly ring: Ring;
  readonly country: string | null;
  readonly rating: number | null;
  readonly review: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

/** FR-PAGE-001 to FR-PAGE-004, FR-PAGE-007: what a book's page shows, from one entry of it. */
export interface BookPage {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  /** FR-PAGE-003: the average of the stars given, with how many gave them. */
  readonly rating: { readonly average: number; readonly count: number } | null;
  readonly readers: readonly Reader[];
  /** The viewer's own entry of this book, if they have one. */
  readonly mine: { readonly bookId: string; readonly status: 'started' | 'finished' } | null;
}

/** A book named by title, author and ISBN, as a search result names it (FR-PAGE-001). */
export interface NamedBook {
  readonly title: string;
  readonly author: string | null;
  readonly isbn: string | null;
  readonly coverUrl: string | null;
}

/**
 * The page of a book: an entry the viewer may see (their own, or of someone sharing a group:
 * `visible`), else not found; or a book named by a search result. Readers are those of `people`
 * (the chosen group, or all groups) with the same book; nobody outside the viewer's groups ever
 * shows (FR-GROUP-003).
 */
export async function bookPage(
  db: Queryable,
  of: { readonly bookId: string } | NamedBook,
  viewerId: string,
  visible: readonly string[],
  people: readonly string[],
): Promise<BookPage | null> {
  if (!isUuid(viewerId)) return null;
  let book: { title: string; author: string | null; cover_url: string | null; isbn: string | null };
  if ('bookId' in of) {
    if (!isUuid(of.bookId)) return null;
    const { rows: found } = await db.query<typeof book>(`SELECT title, author, cover_url, isbn FROM books WHERE id = $1 AND user_id = ANY($2::uuid[])`, [
      of.bookId,
      visible.filter(isUuid),
    ]);
    if (!found[0]) return null;
    book = found[0];
  } else {
    book = { title: of.title, author: of.author, cover_url: of.coverUrl, isbn: of.isbn };
  }

  const { rows } = await db.query<{
    id: string;
    user_id: string;
    display_name: string;
    status: 'started' | 'finished';
    ring: Ring;
    country: string | null;
    rating: number | null;
    review: string | null;
    started_at: Date;
    finished_at: Date | null;
    cover_url: string | null;
    isbn: string | null;
  }>(
    `SELECT b.id, b.user_id, u.display_name, b.status, b.ring, b.country, b.rating, b.review, b.started_at, b.finished_at, b.cover_url, b.isbn
       FROM (SELECT $1::text AS title, $2::text AS author, $3::text AS isbn) x
       JOIN books b ON ${SAME_BOOK}
       JOIN users u ON u.id = b.user_id
      WHERE b.user_id = ANY($4::uuid[]) OR b.user_id = $5
      ORDER BY u.display_name, b.started_at`,
    [book.title, book.author, book.isbn, people.filter(isUuid), viewerId],
  );
  const inGroup = rows.filter((row) => row.user_id !== viewerId || people.includes(viewerId));
  const readers = inGroup.map((row) => ({
    bookId: row.id,
    user: { id: row.user_id, displayName: row.display_name },
    status: row.status,
    ring: row.ring,
    country: row.country,
    rating: row.rating,
    review: row.review,
    startedAt: row.started_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
  }));
  const rated = readers.flatMap((r) => (r.rating === null ? [] : [r.rating]));
  const own = rows.find((row) => row.user_id === viewerId);
  return {
    title: book.title,
    author: book.author,
    // FR-BOOK-018: one's own cover first, e.g. a photo in place of a wrong one.
    coverUrl: own?.cover_url ?? book.cover_url ?? rows.find((row) => row.cover_url)?.cover_url ?? null,
    isbn: book.isbn ?? rows.find((row) => row.isbn)?.isbn ?? null,
    rating: rated.length > 0 ? { average: rated.reduce((sum, r) => sum + r, 0) / rated.length, count: rated.length } : null,
    readers,
    mine: own ? { bookId: own.id, status: own.status } : null,
  };
}

/** FR-PAGE-002: cached details of a book, by key; null when missing or too old. */
export async function cachedDetails(db: Queryable, key: string, maxAgeMs: number, emptyMaxAgeMs: number): Promise<unknown> {
  const { rows } = await db.query<{ details: unknown; age_ms: number }>(
    `SELECT details, (EXTRACT(EPOCH FROM now() - fetched_at) * 1000)::float8 AS age_ms FROM book_details WHERE key = $1`,
    [key],
  );
  const row = rows[0];
  if (!row) return null;
  const empty = typeof row.details === 'object' && row.details !== null && Object.keys(row.details).length === 0;
  return row.age_ms <= (empty ? emptyMaxAgeMs : maxAgeMs) ? row.details : null;
}

export async function saveDetails(db: Queryable, key: string, details: object): Promise<void> {
  await db.query(
    `INSERT INTO book_details (key, details) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET details = EXCLUDED.details, fetched_at = now()`,
    [key, JSON.stringify(details)],
  );
}

/** FR-STATS-002: the books without a page count, newest first. */
export async function booksWithoutPages(db: Queryable): Promise<{ id: string; title: string; author: string | null; isbn: string | null }[]> {
  const { rows } = await db.query<{ id: string; title: string; author: string | null; isbn: string | null }>(
    'SELECT id, title, author, isbn FROM books WHERE pages IS NULL ORDER BY started_at DESC, id LIMIT 1000',
  );
  return rows;
}

/** FR-STATS-002: fills in a page count, never over one a reader entered meanwhile. Answers 1 if it did. */
export async function savePages(db: Queryable, bookId: string, pages: number): Promise<number> {
  const { rowCount } = await db.query('UPDATE books SET pages = $2 WHERE id = $1 AND pages IS NULL', [bookId, pages]);
  return rowCount ?? 0;
}
