import { api } from '../../core/api.ts';

/**
 * FR-BOARD-007: opening Activity marks it seen, on the server so every device knows. The first
 * opening after the app starts is the visit: when Activity was opened before that is where the
 * "New since your last visit" divider goes, until the app starts again.
 */
let visit: Promise<string | null> | null = null;
const SEEN = 'leseringe:board-seen';

export function openActivity(): Promise<string | null> {
  const marked = api<{ before: string | null }>('POST', 'books/board/seen', {})
    .then((result) => {
      window.dispatchEvent(new Event(SEEN));
      return result.ok ? result.data.before : null;
    })
    .catch(() => null);
  visit ??= marked;
  return visit;
}

/** Called when Activity was marked seen: the dot goes. */
export function onSeen(listener: () => void): () => void {
  window.addEventListener(SEEN, listener);
  return () => window.removeEventListener(SEEN, listener);
}

/** For tests: a new start of the app. */
export function forgetVisit(): void {
  visit = null;
}

/** FR-BOARD-007: the newest entry by someone else since `since`, where the divider goes. */
export function firstNew(events: readonly { readonly id: string; readonly at: string; readonly user: { readonly id: string } }[], since: string | null, me: string): string | null {
  if (since === null) return null;
  const after = new Date(since).getTime();
  return events.find((e) => e.user.id !== me && new Date(e.at).getTime() > after)?.id ?? null;
}
