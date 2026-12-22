import { api } from '../../core/api.ts';
import { onRefresh } from '../../core/refresh.ts';
import type { Profile, Regions } from './types.ts';

/** The countries per ring change only with a new release: asked once. */
let regions: Promise<Regions | null> | null = null;
export function loadRegions(): Promise<Regions | null> {
  regions ??= api<Regions>('GET', 'books/regions').then(
    (result) => (result.ok ? result.data : null),
    () => null,
  );
  return regions.then((value) => {
    if (!value) regions = null;
    return value;
  });
}

export async function loadProfile(userId: string, season: number | null): Promise<Profile | null> {
  const query = season === null ? '' : `?season=${String(season)}`;
  const result = await api<Profile>('GET', `books/profile/${encodeURIComponent(userId)}${query}`).catch(() => null);
  return result?.ok ? result.data : null;
}

/** NFR-UI-003: a group's ring dots, asked once per group for a short while; all members' badges share it. */
const DOTS_FOR_MS = 30_000;
/** NFR-UI-003, FR-PROF-004, FR-PROF-006: each member's filled rings this season, books finished, and the group's books by ring. */
export interface GroupSeason {
  readonly season: number | null;
  readonly rings: Readonly<Record<string, readonly string[]>>;
  readonly finished: Readonly<Record<string, number>>;
  /** FR-PROF-006: books finished together this season, by ring. */
  readonly byRing: Readonly<Record<string, number>>;
}
const NONE: GroupSeason = { season: null, rings: {}, finished: {}, byRing: {} };
const dots = new Map<string, { at: number; rings: Promise<GroupSeason> }>();
export function groupSeason(groupId: string): Promise<GroupSeason> {
  const known = dots.get(groupId);
  if (known && Date.now() - known.at < DOTS_FOR_MS) return known.rings;
  const rings = api<GroupSeason>('GET', `books/groups/${encodeURIComponent(groupId)}/rings`).then(
    (result) => (result.ok ? result.data : NONE),
    () => NONE,
  );
  dots.set(groupId, { at: Date.now(), rings });
  return rings;
}

/** After a change to one's books, the dots are asked again. */
export function forgetRings(): void {
  dots.clear();
}

/** FR-PROF-005: the book just finished, celebrated once when the profile shows next. */
let justFinished: string | null = null;
export const rememberFinished = (bookId: string) => {
  justFinished = bookId;
};
export function takeFinished(): string | null {
  const bookId = justFinished;
  justFinished = null;
  return bookId;
}

/** The user's books changed (started, finished, edited): the status bar and lists ask again. */
const CHANGED = 'leseringe:books-changed';
export function booksChanged(): void {
  forgetRings();
  window.dispatchEvent(new Event(CHANGED));
}
/** Also on a pull to refresh (NFR-UX-009): the board, status row and map ask again. */
export function onBooksChanged(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  const stopRefresh = onRefresh(() => {
    forgetRings();
    listener();
  });
  return () => {
    window.removeEventListener(CHANGED, listener);
    stopRefresh();
  };
}

/** FR-LIST-003: the Add screen, opened to put a book on the reading list. */
let forLater = false;
export const offerLater = () => {
  forLater = true;
};
export function takeLater(): boolean {
  const later = forLater;
  forLater = false;
  return later;
}

/** FR-STATUS-003: a suggested book handed to the Add screen, which opens with it filled in. */
export interface NextBook {
  readonly title: string;
  readonly author: string;
  readonly coverUrl: string | null;
  /** FR-PAGE-002: kept with the new entry, so its page finds the details. */
  readonly isbn?: string | null;
  /** FR-LIST-004: from the reading list, with what is known of it. */
  readonly entry?: string;
  readonly ring?: string | null;
  readonly country?: string | null;
  readonly pages?: number | null;
  /** FR-LIST-005: read already: counted as finished. */
  readonly read?: boolean;
}
let nextBook: NextBook | null = null;
export const offerNext = (book: NextBook) => {
  nextBook = book;
};
export function takeNext(): NextBook | null {
  const book = nextBook;
  nextBook = null;
  return book;
}
