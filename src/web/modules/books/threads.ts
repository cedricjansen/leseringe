/** What a comment needs to find its place in a conversation. */
interface Placed {
  readonly id: string;
  readonly createdAt: string;
  /** The shown comment it answers. */
  readonly under: string | null;
}

export interface ThreadItem<T> {
  readonly comment: T;
  readonly reply: boolean;
  /** Another reply of the same thread follows, so its line goes on. */
  readonly more: boolean;
}

/**
 * FR-COMMENT-009: a conversation as threads: each first comment with all replies below it, also
 * replies to replies, by time. `newest` keeps only that many of the latest comments (FR-COMMENT-007).
 */
export function threaded<T extends Placed>(comments: readonly T[], newest = Infinity): ThreadItem<T>[] {
  const byTime = [...comments].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const byId = new Map(byTime.map((c) => [c.id, c]));
  const first = (comment: T): T => {
    let at = comment;
    // A reply is always newer than what it answers; the count only guards against broken data.
    for (let i = 0; i < byTime.length; i++) {
      const next = at.under === null ? undefined : byId.get(at.under);
      if (!next) break;
      at = next;
    }
    return at;
  };
  const shown = newest === Infinity ? byTime : byTime.slice(-newest);
  const threads = new Map<T, T[]>(byTime.map((c) => [c, []]));
  for (const comment of shown) threads.get(first(comment))?.push(comment);
  return [...threads.values()].flatMap((thread) =>
    thread.map((comment, i) => ({ comment, reply: comment.under !== null, more: i < thread.length - 1 })),
  );
}
