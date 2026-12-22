import type { TabId } from './module.ts';

/** Opens a tab from inside a screen, as the tab bar does, with its own address in the history. */
export function goToTab(tab: TabId): void {
  window.history.pushState(null, '', `/${tab}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * FR-PAGE-001: a book's page: an entry by its id, or a book named by a search result. It opens over
 * the current tab, with an address of its own that can be shared: /activity/book/<id>.
 */
export type BookRef =
  | { readonly bookId: string }
  | { readonly title: string; readonly author: string | null; readonly isbn: string | null; readonly coverUrl: string | null };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The book named by an address, if it is a book page's. */
export function bookFromLocation(pathname: string, search: string): BookRef | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[1] !== 'book') return null;
  if (parts[2] !== undefined) return ID.test(parts[2]) && parts.length === 3 ? { bookId: parts[2].toLowerCase() } : null;
  const query = new URLSearchParams(search);
  const title = query.get('title');
  if (!title) return null;
  return { title, author: query.get('author'), isbn: query.get('isbn'), coverUrl: query.get('cover') };
}

export function bookAddress(tab: string, book: BookRef): string {
  if ('bookId' in book) return `/${tab}/book/${encodeURIComponent(book.bookId)}`;
  const query = new URLSearchParams({ title: book.title });
  if (book.author) query.set('author', book.author);
  if (book.isbn) query.set('isbn', book.isbn);
  if (book.coverUrl) query.set('cover', book.coverUrl);
  return `/${tab}/book?${query.toString()}`;
}

/** What the app notes with a history entry: what lies over the tab, and how far down one was when leaving. */
interface Entry {
  readonly book?: boolean;
  readonly person?: PersonRef;
  readonly top?: number;
}
const entry = (): Entry | null => window.history.state as Entry | null;

/** Notes the place on the current screen, then goes on to an address over it. */
function goOver(state: Entry, address: string): void {
  window.history.replaceState({ ...entry(), top: document.getElementById('main')?.scrollTop ?? 0 }, '');
  window.history.pushState(state, '', address);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** How far down the screen of the current address was when it was left. */
export const placeKept = (): number => entry()?.top ?? 0;

/** Whether a page over the tab was opened inside the app, so that Back leads to where it was opened. */
export const openedHere = (): boolean => entry()?.book === true || entry()?.person !== undefined;

/** FR-PROF-007: a person's profile over the current screen: /activity/person/<id>. */
export interface PersonRef {
  readonly id: string;
  readonly displayName: string;
  /** The name of the screen it was opened from, where that is not the tab. */
  readonly from?: string;
  /** The book page it was opened from, which waits beneath. */
  readonly over?: string;
}

/** The person whose profile the current address shows; the name is kept with the history entry, not in the address. */
export function personFromLocation(pathname: string): PersonRef | null {
  const parts = pathname.split('/').filter(Boolean);
  const person = entry()?.person;
  return person && parts.length === 3 && parts[1] === 'person' && person.id === parts[2] ? person : null;
}

export function openPerson(person: { readonly id: string; readonly displayName: string }, from?: string): void {
  const { pathname, search } = window.location;
  const tab = pathname.split('/').filter(Boolean)[0] ?? 'activity';
  goOver(
    { person: { id: person.id, displayName: person.displayName, ...(from ? { from } : {}), ...(bookFromLocation(pathname, search) ? { over: pathname + search } : {}) } },
    `/${tab}/person/${encodeURIComponent(person.id)}`,
  );
}

/** Opens a book's page over the current tab; Back returns to where it was opened. */
export function openBook(book: BookRef): void {
  const tab = window.location.pathname.split('/').filter(Boolean)[0] ?? 'activity';
  goOver({ book: true }, bookAddress(tab, book));
}

/** FR-STATS-010: opens the Map tab at a book's pin. */
export function openOnMap(bookId: string): void {
  window.history.pushState(null, '', `/map?pin=${encodeURIComponent(bookId)}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** FR-STATS-010: the pin the Map tab was opened at, once: the address is then the tab's own again. */
export function takePin(): string | null {
  const pin = new URLSearchParams(window.location.search).get('pin');
  if (window.location.pathname !== '/map' || !pin || !ID.test(pin)) return null;
  window.history.replaceState(window.history.state, '', '/map');
  return pin.toLowerCase();
}
