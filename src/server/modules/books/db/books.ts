import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { Ring } from '../regions.ts';
import { seasonOf } from '../seasons.ts';
import { dropCover } from './covers.ts';
import { MILESTONES_OF_PEOPLE, type MilestoneKind } from './milestones.ts';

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
  /** FR-PAGE-002: the ISBN it was started with, from the search, when known. */
  readonly isbn: string | null;
  /** FR-BOOK-017: how many pages it has; null only for books added before this was asked. */
  readonly pages: number | null;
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
  isbn: string | null;
  pages: number | null;
}

const COLUMNS = 'id, title, author, cover_url, ring, country, status, started_at, finished_at, rating, review, isbn, pages';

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
  isbn: row.isbn,
  pages: row.pages,
});

export interface NewBook {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: Ring;
  readonly country: string | null;
  readonly isbn?: string | null;
  readonly pages?: number | null;
}

/** FR-BOOK-006: stars and review of a finished book. */
export interface Finish {
  readonly rating: number | null;
  readonly review: string | null;
}

/** FR-BOOK-001: a book the user starts reading now, or (FR-LIST-005) one read already, finished at once. Values are checked by the route. */
export async function startBook(db: Queryable, userId: string, book: NewBook, finish: Finish | null = null): Promise<Book> {
  const { rows } = await db.query<BookRow>(
    `INSERT INTO books (user_id, title, author, cover_url, ring, country, isbn, pages, status, finished_at, rating, review)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $9::boolean THEN 'finished' ELSE 'started' END, CASE WHEN $9::boolean THEN now() END, $10, $11) RETURNING ${COLUMNS}`,
    [userId, book.title, book.author, book.coverUrl, book.ring, book.country, book.isbn ?? null, book.pages ?? null, finish !== null, finish?.rating ?? null, finish?.review ?? null],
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
  finish: Finish,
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
    // FR-BOARD-002: the finish entry goes, and its reactions with it.
    `WITH gone AS (
       DELETE FROM reactions
        WHERE book_id = $1 AND kind = 'finished'
          AND EXISTS (SELECT 1 FROM books WHERE id = $1 AND user_id = $2 AND status = 'finished')
     )
     UPDATE books SET status = 'started', finished_at = NULL, rating = NULL, review = NULL, updated_at = now()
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
  /** FR-BOOK-017: left out, the page count stays. */
  readonly pages?: number | null;
}

/** FR-BOOK-008: the book as edited. Values are checked by the route; the database refuses a rating on a started book. */
export async function editBook(db: Queryable, userId: string, bookId: string, book: BookChanges): Promise<Book | undefined> {
  if (!isUuid(userId) || !isUuid(bookId)) return undefined;
  const { rows } = await db.query<BookRow>(
    // FR-MAP-006: a moved pin goes back to its automatic place when the country changes.
    `UPDATE books SET title = $3, author = $4, cover_url = $5, ring = $6, country = $7, rating = $8, review = $9, pages = coalesce($10, pages), updated_at = now(),
            pin_lon = CASE WHEN country IS NOT DISTINCT FROM $7 THEN pin_lon END,
            pin_lat = CASE WHEN country IS NOT DISTINCT FROM $7 THEN pin_lat END
      WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [bookId, userId, book.title, book.author, book.coverUrl, book.ring, book.country, book.rating, book.review, book.pages ?? null],
  );
  return rows[0] ? toBook(rows[0]) : undefined;
}

/** FR-BOOK-018: another cover for one's own book, or none; the photo it had goes if nobody else uses it. */
export async function setCover(db: Queryable, userId: string, bookId: string, cover: string | null): Promise<boolean> {
  const before = await ownBook(db, userId, bookId);
  if (!before) return false;
  await db.query('UPDATE books SET cover_url = $3, updated_at = now() WHERE id = $1 AND user_id = $2', [bookId, userId, cover]);
  await dropCover(db, before.coverUrl);
  return true;
}

/** A pin's place on the map, [longitude, latitude]. */
export type Pin = readonly [number, number];

/**
 * FR-MAP-006: puts the pin of one's own book at a place (already checked to be in its country),
 * or back to its automatic place with null. False if it was not the user's book.
 */
export async function placePin(db: Queryable, userId: string, bookId: string, pin: Pin | null): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(bookId)) return false;
  const { rowCount } = await db.query('UPDATE books SET pin_lon = $3, pin_lat = $4 WHERE id = $1 AND user_id = $2', [bookId, userId, pin?.[0] ?? null, pin?.[1] ?? null]);
  return rowCount === 1;
}

/** FR-BOOK-008: gone for good. False if it was not the user's book. */
export async function deleteBook(db: Queryable, userId: string, bookId: string): Promise<boolean> {
  if (!isUuid(userId) || !isUuid(bookId)) return false;
  const { rows } = await db.query<{ cover_url: string | null }>('DELETE FROM books WHERE id = $1 AND user_id = $2 RETURNING cover_url', [bookId, userId]);
  await dropCover(db, rows[0]?.cover_url);
  return rows.length === 1;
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

/** FR-PROF-004: how many books each user finished in a season. */
export async function finishedCounts(db: Queryable, userIds: readonly string[], season: number): Promise<Map<string, number>> {
  const ids = userIds.filter(isUuid);
  const counts = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return counts;
  const { rows } = await db.query<{ user_id: string; n: number }>(
    `SELECT user_id, count(*)::int AS n FROM books
      WHERE user_id = ANY($1::uuid[]) AND status = 'finished'
        AND GREATEST(2027, EXTRACT(YEAR FROM finished_at AT TIME ZONE 'Europe/Berlin')::int) = $2
      GROUP BY user_id`,
    [ids, season],
  );
  for (const row of rows) counts.set(row.user_id, row.n);
  return counts;
}

/** FR-PROF-006: how many books the users finished together in a season, by ring. */
export async function finishedByRing(db: Queryable, userIds: readonly string[], season: number): Promise<Record<Ring, number>> {
  const counts: Record<Ring, number> = { europe: 0, asia: 0, africa: 0, oceania: 0, americas: 0 };
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return counts;
  const { rows } = await db.query<{ ring: Ring; n: number }>(
    `SELECT ring, count(*)::int AS n FROM books
      WHERE user_id = ANY($1::uuid[]) AND status = 'finished'
        AND GREATEST(2027, EXTRACT(YEAR FROM finished_at AT TIME ZONE 'Europe/Berlin')::int) = $2
      GROUP BY ring`,
    [ids, season],
  );
  for (const row of rows) counts[row.ring] = row.n;
  return counts;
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

/** FR-BOARD-003, FR-BOARD-008: what an entry of the board is about. */
export type BoardKind = 'started' | 'finished' | MilestoneKind;
/** The order of entries at the same moment, oldest first: a finish's milestones show above it. */
const KIND_ORDER = `CASE e.kind WHEN 'started' THEN 0 WHEN 'finished' THEN 1 WHEN 'ring' THEN 2 ELSE 3 END`;
const kindOrder = (kind: BoardKind) => ({ started: 0, finished: 1, ring: 2, rings: 3 })[kind];

/**
 * FR-BOARD-003: an entry of the board: a book started, or finished; two separate entries.
 * FR-BOARD-008: or a milestone, with the book that caused it.
 */
export interface BoardEvent {
  readonly id: string;
  readonly kind: BoardKind;
  readonly at: string;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: Book;
  /** FR-BOARD-008: a milestone's ring count: 1 (first ring), 3, or 5 (all five). */
  readonly place?: number;
}

/** Where the next page of the board starts: the last entry's exact time, kind and book. */
export interface BoardCursor {
  readonly at: string;
  readonly kind: BoardKind;
  readonly bookId: string;
}

const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_(started|finished|ring|rings)_([0-9a-f-]{36})$/;

export const formatCursor = (cursor: BoardCursor): string => `${cursor.at}_${cursor.kind}_${cursor.bookId}`;

export function parseCursor(text: string): BoardCursor | undefined {
  const match = CURSOR.exec(text);
  if (!match?.[1] || !match[3] || !isUuid(match[3])) return undefined;
  return { at: match[1], kind: match[2] as BoardCursor['kind'], bookId: match[3] };
}

interface BoardRow extends BookRow {
  kind: BoardKind;
  place: number | null;
  at_text: string;
  user_id: string;
  display_name: string;
}

/** FR-BOARD-010: the Activity filters. */
export const BOARD_FILTERS = ['all', 'finished', 'started', 'mentions'] as const;

/**
 * FR-BOARD-010: which entries the board shows. "mentions": entries with a comment that mentions
 * `viewer`, counting only comments of `visible` people (FR-COMMENT-007), never deleted ones.
 */
export type BoardFilter = { readonly show: 'all' | 'finished' | 'started' } | { readonly show: 'mentions'; readonly viewer: string; readonly visible: readonly string[] };

/**
 * FR-BOARD-001, FR-BOARD-003: the books of these people as a timeline, newest first:
 * starting and finishing are separate entries. Pages of `limit`, continued after `after`.
 * Times are compared to the microsecond, so no entry is skipped or repeated between pages.
 */
export async function boardEvents(
  db: Queryable,
  userIds: readonly string[],
  after: BoardCursor | undefined,
  limit: number,
  filter: BoardFilter = { show: 'all' },
): Promise<{ events: BoardEvent[]; next: string | null }> {
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return { events: [], next: null };
  if (filter.show === 'mentions' && !isUuid(filter.viewer)) return { events: [], next: null };
  const { rows } = await db.query<BoardRow>(
    `WITH ${MILESTONES_OF_PEOPLE},
     events AS (
       SELECT id AS book_id, 'started' AS kind, started_at AS at, NULL::int AS place FROM books
        -- FR-LIST-005: a book added as read already was never started here.
        WHERE user_id = ANY($1::uuid[]) AND started_at IS DISTINCT FROM finished_at
       UNION ALL
       SELECT id, 'finished', finished_at, NULL FROM books WHERE user_id = ANY($1::uuid[]) AND status = 'finished'
       UNION ALL
       SELECT id, 'ring', finished_at, place FROM ring_milestones
       UNION ALL
       SELECT id, 'rings', finished_at, 5 FROM rings_all
     )
     SELECT e.kind, e.place, to_char(e.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_text,
            b.id, b.title, b.author, b.cover_url, b.ring, b.country, b.status, b.started_at, b.finished_at, b.rating, b.review, b.isbn, b.pages,
            u.id AS user_id, u.display_name
       FROM events e JOIN books b ON b.id = e.book_id JOIN users u ON u.id = b.user_id
      WHERE ($2::timestamptz IS NULL
         OR (e.at, ${KIND_ORDER}, e.book_id) < ($2::timestamptz, $3::int, $4::uuid))
        AND ($6::text = 'all'
         OR ($6::text IN ('started', 'finished') AND e.kind = $6::text)
         OR ($6::text = 'mentions' AND EXISTS (
              SELECT 1 FROM comments c JOIN comment_mentions m ON m.comment_id = c.id
               WHERE c.book_id = e.book_id AND c.kind = e.kind AND c.deleted_at IS NULL
                 AND m.user_id = $7::uuid AND c.user_id = ANY($8::uuid[]))))
      ORDER BY e.at DESC, ${KIND_ORDER} DESC, e.book_id DESC
      LIMIT $5`,
    [
      ids,
      after?.at ?? null,
      after ? kindOrder(after.kind) : null,
      after?.bookId ?? null,
      limit + 1,
      filter.show,
      filter.show === 'mentions' ? filter.viewer : null,
      filter.show === 'mentions' ? filter.visible.filter(isUuid) : [],
    ],
  );
  const page = rows.slice(0, limit);
  const events = page.map((row) => ({
    id: `${row.id}-${row.kind}`,
    kind: row.kind,
    at: row.at_text,
    user: { id: row.user_id, displayName: row.display_name },
    book: toBook(row),
    ...(row.place === null ? {} : { place: row.place }),
  }));
  const last = page.at(-1);
  return { events, next: rows.length > limit && last ? formatCursor({ at: last.at_text, kind: last.kind, bookId: last.id }) : null };
}

/** FR-MAP-002: a book on the map, with its reader. */
export interface MapBook {
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: Book;
  /** FR-MAP-006: where the reader put the pin; null for its automatic place. */
  readonly pin: Pin | null;
}

/** The most pins the map shows; the newest books first. */
export const MAP_LIMIT = 2000;

type MapRow = BookRow & { user_id: string; display_name: string; pin_lon: number | null; pin_lat: number | null };

const MAP_ROWS = `SELECT b.id, b.title, b.author, b.cover_url, b.ring, b.country, b.status, b.started_at, b.finished_at, b.rating, b.review, b.isbn, b.pages,
            b.pin_lon, b.pin_lat, u.id AS user_id, u.display_name
       FROM books b JOIN users u ON u.id = b.user_id`;

const toMapBook = (row: MapRow): MapBook => ({
  user: { id: row.user_id, displayName: row.display_name },
  book: toBook(row),
  pin: row.pin_lon !== null && row.pin_lat !== null ? [row.pin_lon, row.pin_lat] : null,
});

/** FR-MAP-002, FR-GROUP-003: the books of the given people, newest first, for the map. */
export async function mapBooks(db: Queryable, userIds: readonly string[]): Promise<MapBook[]> {
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return [];
  const { rows } = await db.query<MapRow>(
    `${MAP_ROWS}
      WHERE b.user_id = ANY($1::uuid[])
      ORDER BY b.started_at DESC, b.id
      LIMIT $2`,
    [ids, MAP_LIMIT],
  );
  return rows.map(toMapBook);
}

/**
 * FR-STATS-001, FR-SEASON-002: what these people are reading now and what they finished in a
 * season, with each book's pin, the newest first.
 */
export async function seasonBooks(db: Queryable, userIds: readonly string[], season: number): Promise<MapBook[]> {
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return [];
  const { rows } = await db.query<MapRow>(
    `${MAP_ROWS}
      WHERE b.user_id = ANY($1::uuid[])
        AND (b.status = 'started'
             OR GREATEST(2027, EXTRACT(YEAR FROM b.finished_at AT TIME ZONE 'Europe/Berlin')::int) = $2)
      ORDER BY coalesce(b.finished_at, b.started_at) DESC, b.id`,
    [ids, season],
  );
  return rows.map(toMapBook);
}

/** FR-STATUS-003: a book others finished, offered as the next one to read. */
export interface Suggestion {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  /** The average of the stars given, or null if nobody rated it. */
  readonly rating: number | null;
  readonly readers: number;
}

/** The most suggestions offered. */
export const SUGGESTION_LIMIT = 5;

/**
 * FR-STATUS-003: books the given people finished, best rated first, the same title and author
 * counted once, leaving out every book the user has on their own list already.
 */
export async function suggestions(db: Queryable, userId: string, peopleIds: readonly string[]): Promise<Suggestion[]> {
  const ids = peopleIds.filter((id) => isUuid(id) && id !== userId);
  if (ids.length === 0 || !isUuid(userId)) return [];
  const { rows } = await db.query<{ title: string; author: string | null; cover_url: string | null; rating: number | null; readers: number }>(
    `SELECT min(b.title) AS title, min(b.author) AS author, max(b.cover_url) AS cover_url,
            avg(b.rating)::float8 AS rating, count(*)::int AS readers
       FROM books b
      WHERE b.user_id = ANY($1::uuid[]) AND b.status = 'finished'
        AND NOT EXISTS (
          SELECT 1 FROM books own
           WHERE own.user_id = $2 AND lower(own.title) = lower(b.title)
             AND coalesce(lower(own.author), '') = coalesce(lower(b.author), ''))
      GROUP BY lower(b.title), coalesce(lower(b.author), '')
      ORDER BY avg(b.rating) DESC NULLS LAST, count(*) DESC, max(b.finished_at) DESC
      LIMIT $3`,
    [ids, userId, SUGGESTION_LIMIT],
  );
  return rows.map((row) => ({ title: row.title, author: row.author, coverUrl: row.cover_url, rating: row.rating, readers: row.readers }));
}
