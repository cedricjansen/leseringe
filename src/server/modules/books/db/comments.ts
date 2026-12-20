import { isUuid } from '../../../core/db/ids.ts';
import type { Queryable } from '../../../core/db/pool.ts';
import type { EntryKind, Reaction } from './reactions.ts';

/** FR-COMMENT-001, FR-COMMENT-002, FR-COMMENT-004, FR-COMMENT-006: a comment as a viewer sees it. */
export interface Comment {
  readonly id: string;
  readonly user: { readonly id: string; readonly displayName: string };
  /** Empty once deleted. */
  readonly body: string;
  readonly createdAt: string;
  readonly edited: boolean;
  readonly deleted: boolean;
  /** The comment it answers, when the viewer may see that one and it is not deleted. */
  readonly answers: { readonly id: string; readonly user: { readonly id: string; readonly displayName: string }; readonly excerpt: string } | null;
  readonly reactions: readonly Reaction[];
  readonly canEdit: boolean;
  readonly canDelete: boolean;
}

const EXCERPT = 80;
const excerpt = (body: string) => {
  const chars = Array.from(body.replace(/\s+/g, ' '));
  return chars.length > EXCERPT ? `${chars.slice(0, EXCERPT - 1).join('').trimEnd()}…` : chars.join('');
};

/** The entry a comment belongs to, its owner and the comment's author. */
export async function commentOf(
  db: Queryable,
  commentId: string,
): Promise<{ bookId: string; kind: EntryKind; owner: string; author: string; deleted: boolean } | undefined> {
  if (!isUuid(commentId)) return undefined;
  const { rows } = await db.query<{ book_id: string; kind: EntryKind; owner: string; user_id: string; deleted: boolean }>(
    `SELECT c.book_id, c.kind, b.user_id AS owner, c.user_id, c.deleted_at IS NOT NULL AS deleted
       FROM comments c JOIN books b ON b.id = c.book_id WHERE c.id = $1`,
    [commentId],
  );
  const row = rows[0];
  return row ? { bookId: row.book_id, kind: row.kind, owner: row.owner, author: row.user_id, deleted: row.deleted } : undefined;
}

/** FR-COMMENT-004: an admin of a group where both the entry's owner and the comment's author are. */
export async function adminOver(db: Queryable, viewerId: string, owner: string, author: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM memberships a
       JOIN memberships o ON o.group_id = a.group_id AND o.user_id = $2 AND o.state = 'active'
       JOIN memberships w ON w.group_id = a.group_id AND w.user_id = $3 AND w.state = 'active'
      WHERE a.user_id = $1 AND a.role = 'admin' AND a.state = 'active' LIMIT 1`,
    [viewerId, owner, author],
  );
  return rows.length > 0;
}

export async function addComment(
  db: Queryable,
  comment: { readonly bookId: string; readonly kind: EntryKind; readonly userId: string; readonly body: string; readonly parentId: string | null },
): Promise<string | 'no_parent'> {
  // A reply answers a comment of the same entry.
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO comments (book_id, kind, user_id, body, parent_id)
     SELECT $1, $2, $3, $4, $5
      WHERE $5::uuid IS NULL OR EXISTS (SELECT 1 FROM comments p WHERE p.id = $5 AND p.book_id = $1 AND p.kind = $2)
     RETURNING id`,
    [comment.bookId, comment.kind, comment.userId, comment.body, comment.parentId],
  );
  return rows[0]?.id ?? 'no_parent';
}

/** FR-COMMENT-004: only the author edits, and not a deleted comment. */
export async function editComment(db: Queryable, commentId: string, userId: string, body: string): Promise<boolean> {
  const result = await db.query(`UPDATE comments SET body = $3, edited_at = now() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING 1`, [
    commentId,
    userId,
    body,
  ]);
  return result.rows.length > 0;
}

/** FR-COMMENT-004: gone without a trace, or "Comment deleted" while replies answer it. */
export async function deleteComment(db: Queryable, commentId: string): Promise<void> {
  await db.query(
    `WITH answered AS (SELECT EXISTS (SELECT 1 FROM comments WHERE parent_id = $1) AS yes)
     UPDATE comments SET body = '', deleted_at = now(), edited_at = NULL
      WHERE id = $1 AND (SELECT yes FROM answered)`,
    [commentId],
  );
  await db.query(`DELETE FROM comments WHERE id = $1 AND deleted_at IS NULL`, [commentId]);
  await db.query(`DELETE FROM comment_reactions WHERE comment_id = $1`, [commentId]);
}

/** FR-COMMENT-006: a reaction on a comment; "full" past `max` per person, as for entries. */
export async function addCommentReaction(db: Queryable, commentId: string, userId: string, emoji: string, max: number): Promise<'added' | 'full'> {
  const added = await db.query(
    `INSERT INTO comment_reactions (comment_id, user_id, emoji)
     SELECT $1, $2, $3 WHERE (SELECT count(*) FROM comment_reactions WHERE comment_id = $1 AND user_id = $2) < $4
     ON CONFLICT DO NOTHING RETURNING 1`,
    [commentId, userId, emoji, max],
  );
  if (added.rows.length > 0) return 'added';
  const existing = await db.query(`SELECT 1 FROM comment_reactions WHERE comment_id = $1 AND user_id = $2 AND emoji = $3`, [commentId, userId, emoji]);
  return existing.rows.length > 0 ? 'added' : 'full';
}

export async function removeCommentReaction(db: Queryable, commentId: string, userId: string, emoji: string): Promise<void> {
  await db.query(`DELETE FROM comment_reactions WHERE comment_id = $1 AND user_id = $2 AND emoji = $3`, [commentId, userId, emoji]);
}

/** FR-COMMENT-001, FR-COMMENT-007: visible comments per entry, keyed `<bookId>-<kind>`; deleted ones do not count. */
export async function commentCounts(
  db: Queryable,
  entries: readonly { readonly bookId: string; readonly kind: EntryKind }[],
  visible: readonly string[],
): Promise<Map<string, number>> {
  const wanted = entries.filter((e) => isUuid(e.bookId));
  const counts = new Map<string, number>();
  if (wanted.length === 0) return counts;
  const { rows } = await db.query<{ book_id: string; kind: EntryKind; count: number }>(
    `SELECT c.book_id, c.kind, count(*)::int AS count
       FROM comments c
       JOIN unnest($1::uuid[], $2::text[]) AS e (book_id, kind) ON e.book_id = c.book_id AND e.kind = c.kind
      WHERE c.deleted_at IS NULL AND c.user_id = ANY($3::uuid[])
      GROUP BY c.book_id, c.kind`,
    [wanted.map((e) => e.bookId), wanted.map((e) => e.kind), visible.filter(isUuid)],
  );
  for (const row of rows) counts.set(`${row.book_id}-${row.kind}`, row.count);
  return counts;
}

/**
 * FR-COMMENT-001 to FR-COMMENT-006: an entry's thread, oldest first, with only the comments of
 * `visible` people (FR-GROUP-003). A deleted comment shows only while replies answer it.
 */
export async function threadOf(
  db: Queryable,
  entry: { readonly bookId: string; readonly kind: EntryKind; readonly owner: string },
  viewerId: string,
  visible: readonly string[],
): Promise<Comment[]> {
  const people = visible.filter(isUuid);
  const { rows } = await db.query<{
    id: string;
    user_id: string;
    display_name: string;
    body: string;
    created_at: Date;
    edited_at: Date | null;
    deleted_at: Date | null;
    parent_id: string | null;
  }>(
    `SELECT c.id, c.user_id, u.display_name, c.body, c.created_at, c.edited_at, c.deleted_at, c.parent_id
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.book_id = $1 AND c.kind = $2 AND c.user_id = ANY($3::uuid[])
      ORDER BY c.created_at, c.id`,
    [entry.bookId, entry.kind, people],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const answered = new Set(rows.flatMap((row) => (row.parent_id ? [row.parent_id] : [])));
  const shown = rows.filter((row) => row.deleted_at === null || answered.has(row.id));
  const reactions = await commentReactions(
    db,
    shown.map((row) => row.id),
    viewerId,
    people,
  );
  // Whether the viewer may delete others' comments here: an admin over both owner and author.
  const authors = [...new Set(shown.map((row) => row.user_id))].filter((a) => a !== viewerId);
  const ruled = new Set<string>();
  for (const author of authors) if (await adminOver(db, viewerId, entry.owner, author)) ruled.add(author);
  return shown.map((row) => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    const deleted = row.deleted_at !== null;
    return {
      id: row.id,
      user: { id: row.user_id, displayName: row.display_name },
      body: row.body,
      createdAt: row.created_at.toISOString(),
      edited: row.edited_at !== null,
      deleted,
      answers: parent && parent.deleted_at === null ? { id: parent.id, user: { id: parent.user_id, displayName: parent.display_name }, excerpt: excerpt(parent.body) } : null,
      reactions: deleted ? [] : (reactions.get(row.id) ?? []),
      canEdit: !deleted && row.user_id === viewerId,
      canDelete: !deleted && (row.user_id === viewerId || ruled.has(row.user_id)),
    };
  });
}

/** FR-COMMENT-006: reactions per comment, counting and naming only `visible` people (FR-BOARD-004). */
async function commentReactions(db: Queryable, commentIds: readonly string[], viewerId: string, visible: readonly string[]): Promise<Map<string, Reaction[]>> {
  const found = new Map<string, Reaction[]>();
  if (commentIds.length === 0) return found;
  const { rows } = await db.query<{ comment_id: string; emoji: string; user_id: string; display_name: string }>(
    `SELECT r.comment_id, r.emoji, r.user_id, u.display_name
       FROM comment_reactions r JOIN users u ON u.id = r.user_id
      WHERE r.comment_id = ANY($1::uuid[]) AND r.user_id = ANY($2::uuid[])
      ORDER BY r.created_at, r.user_id`,
    [commentIds, visible],
  );
  const building = new Map<string, Map<string, { mine: boolean; people: { id: string; displayName: string }[] }>>();
  for (const row of rows) {
    const emojis = building.get(row.comment_id) ?? new Map<string, { mine: boolean; people: { id: string; displayName: string }[] }>();
    building.set(row.comment_id, emojis);
    const entry = emojis.get(row.emoji) ?? { mine: false, people: [] };
    emojis.set(row.emoji, entry);
    entry.people.push({ id: row.user_id, displayName: row.display_name });
    if (row.user_id === viewerId) entry.mine = true;
  }
  for (const [id, emojis] of building) {
    found.set(
      id,
      [...emojis].map(([emoji, entry]) => ({ emoji, count: entry.people.length, mine: entry.mine, people: entry.people })),
    );
  }
  return found;
}
