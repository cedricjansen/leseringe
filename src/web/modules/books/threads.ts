/** What a comment needs to find its place in a conversation. */
interface Placed {
  readonly id: string;
  readonly createdAt: string;
  /** The shown comment it answers. */
  readonly under: string | null;
}

/** Replies are indented up to this many steps, so the text keeps its room on a small phone. */
export const MAX_DEPTH = 2;

export interface ThreadItem<T> {
  readonly comment: T;
  /** Steps of indentation. */
  readonly depth: number;
  /** A curve leads in to it from the photo it answers; at the last step the line comes straight down. */
  readonly curve: boolean;
  /** Its own line goes on below it, to its replies. */
  readonly answered: boolean;
  /** The steps whose lines pass by, on their way to later replies. */
  readonly passing: readonly number[];
}

/**
 * FR-COMMENT-009: a conversation as threads: each comment followed by its replies, by time, each
 * one step further in than what it answers. `newest` keeps only that many of the latest comments
 * (FR-COMMENT-007); a reply shown without its comment stays indented.
 */
export function threaded<T extends Placed>(comments: readonly T[], newest = Infinity): ThreadItem<T>[] {
  const byTime = [...comments].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const shown = newest === Infinity ? byTime : byTime.slice(-newest);
  const ids = new Set(shown.map((c) => c.id));
  const repliesTo = new Map<string, T[]>();
  for (const comment of shown) {
    if (comment.under !== null && ids.has(comment.under)) repliesTo.set(comment.under, [...(repliesTo.get(comment.under) ?? []), comment]);
  }
  const items: ThreadItem<T>[] = [];
  const place = (comment: T, depth: number, curve: boolean, passing: readonly number[]) => {
    const replies = repliesTo.get(comment.id) ?? [];
    items.push({ comment, depth, curve, answered: replies.length > 0, passing });
    replies.forEach((reply, i) => {
      // At the last step there is no room further in: replies follow straight below.
      if (depth === MAX_DEPTH) place(reply, depth, false, passing);
      else place(reply, depth + 1, true, i < replies.length - 1 ? [...passing, depth] : passing);
    });
  };
  for (const comment of shown) {
    if (comment.under === null) place(comment, 0, false, []);
    else if (!ids.has(comment.under)) place(comment, 1, true, []);
  }
  return items;
}
