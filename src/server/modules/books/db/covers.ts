import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import { SAME_BOOK, type NamedBook } from './pages.ts';

/** FR-BOOK-018: a photographed cover, named "photo:<id>" where a book otherwise names a service's cover. */
const REF = /^photo:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
export const coverPhotoId = (cover: string): string | null => REF.exec(cover)?.[1] ?? null;

/** Stores a photo (already re-encoded); returns its name for `cover_url`. */
export async function saveCover(db: Queryable, userId: string, image: Buffer): Promise<string> {
  const { rows } = await db.query<{ id: string }>('INSERT INTO cover_photos (user_id, image) VALUES ($1, $2) RETURNING id', [userId, image]);
  if (!rows[0]) throw new Error('Cover not saved.');
  return `photo:${rows[0].id}`;
}

/**
 * The photo, if the viewer may see it: they took it, or it is the cover of a book or an entry of a
 * reading list they may see (`visible`: the people sharing a group with them, FR-GROUP-003).
 */
export async function coverImage(db: Queryable, photoId: string, viewerId: string, visible: readonly string[]): Promise<Buffer | undefined> {
  if (!isUuid(photoId) || !isUuid(viewerId)) return undefined;
  const { rows } = await db.query<{ image: Buffer }>(
    `SELECT p.image FROM cover_photos p
      WHERE p.id = $1
        AND (p.user_id = $2::uuid
         OR EXISTS (SELECT 1 FROM books b WHERE b.cover_url = 'photo:' || p.id AND (b.user_id = $2::uuid OR b.user_id = ANY($3::uuid[])))
         OR EXISTS (SELECT 1 FROM reading_list l WHERE l.cover_url = 'photo:' || p.id
                       AND (l.user_id = $2::uuid OR (l.read_at IS NULL AND l.user_id = ANY($3::uuid[])))))`,
    [photoId, viewerId, visible.filter(isUuid)],
  );
  return rows[0]?.image;
}

/** The newest photo these people have of the same book (FR-PAGE-007). */
export async function sharedCover(db: Queryable, book: Omit<NamedBook, 'coverUrl'>, people: readonly string[]): Promise<string | null> {
  const { rows } = await db.query<{ cover_url: string }>(
    `SELECT b.cover_url
       FROM (SELECT $1::text AS title, $2::text AS author, $3::text AS isbn) x
       JOIN (SELECT user_id, title, author, isbn, cover_url FROM books WHERE cover_url LIKE 'photo:%'
             UNION ALL
             SELECT user_id, title, author, isbn, cover_url FROM reading_list WHERE cover_url LIKE 'photo:%' AND read_at IS NULL) b ON ${SAME_BOOK}
       JOIN cover_photos p ON b.cover_url = 'photo:' || p.id
      WHERE b.user_id = ANY($4::uuid[])
      ORDER BY p.created_at DESC, p.id
      LIMIT 1`,
    [book.title, book.author, book.isbn, people.filter(isUuid)],
  );
  return rows[0]?.cover_url ?? null;
}

/** A photo goes with the last book or list entry using it. */
export async function dropCover(db: Queryable, cover: string | null | undefined): Promise<void> {
  const photoId = cover ? coverPhotoId(cover) : null;
  if (!photoId) return;
  await db.query(
    `DELETE FROM cover_photos p WHERE p.id = $1
        AND NOT EXISTS (SELECT 1 FROM books b WHERE b.cover_url = 'photo:' || p.id)
        AND NOT EXISTS (SELECT 1 FROM reading_list l WHERE l.cover_url = 'photo:' || p.id)`,
    [photoId],
  );
}

/** Photos taken for a book that was then never added, a day later. */
export async function dropUnusedCovers(db: Queryable): Promise<number> {
  const { rowCount } = await db.query(
    `DELETE FROM cover_photos p WHERE p.created_at < now() - interval '1 day'
        AND NOT EXISTS (SELECT 1 FROM books b WHERE b.cover_url = 'photo:' || p.id)
        AND NOT EXISTS (SELECT 1 FROM reading_list l WHERE l.cover_url = 'photo:' || p.id)`,
  );
  return rowCount ?? 0;
}
