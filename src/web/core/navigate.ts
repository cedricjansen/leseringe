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

/** A page over the tab: a book's, by its address, or a person's profile. */
export interface Layer {
  readonly path: string;
  readonly person?: PersonRef;
  /** The name of the screen it was opened from, where that is neither the tab nor another layer. */
  readonly from?: string;
}

/** FR-PROF-007: whose profile it is. The name is kept with the history entry, not in the address. */
export interface PersonRef {
  readonly id: string;
  readonly displayName: string;
}

/**
 * What the app notes with a history entry: the pages lying over the tab, the topmost last, so that
 * each stays as it was left; and how far down one was when leaving.
 */
interface Entry {
  readonly layers?: readonly Layer[];
  readonly top?: number;
}
const entry = (): Entry | null => window.history.state as Entry | null;
const here = () => window.location.pathname + window.location.search;
const tabHere = () => window.location.pathname.split('/').filter(Boolean)[0] ?? 'activity';

/** The pages over the tab at an address: those it was reached through, or the book a shared address names. */
export function layersAt(path: string): readonly Layer[] {
  const kept = entry()?.layers;
  if (kept?.at(-1)?.path === path) return kept;
  return bookAt(path) ? [{ path }] : [];
}

export function bookAt(path: string): BookRef | null {
  const [pathname = '/', search = ''] = path.split(/(?=\?)/);
  return bookFromLocation(pathname, search);
}

/** Notes the place on the current screen, then opens a page over it. */
function openLayer(layer: Layer): void {
  const layers = layersAt(here());
  if (layers.at(-1)?.path === layer.path) return;
  window.history.replaceState({ ...entry(), top: document.getElementById('main')?.scrollTop ?? 0 }, '');
  window.history.pushState({ layers: [...layers, layer] }, '', layer.path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** How far down the screen of the current address was when it was left. */
export const placeKept = (): number => entry()?.top ?? 0;

/** Whether a page over the tab was opened inside the app, so that Back leads to where it was opened. */
export const openedHere = (): boolean => entry()?.layers !== undefined;

/** FR-PROF-007: opens a person's profile over the current screen: /activity/person/<id>. */
export function openPerson({ id, displayName }: PersonRef, from?: string): void {
  openLayer({ path: `/${tabHere()}/person/${encodeURIComponent(id)}`, person: { id, displayName }, ...(from ? { from } : {}) });
}

/** Opens a book's page over the current screen; Back returns to where it was opened. */
export function openBook(book: BookRef): void {
  openLayer({ path: bookAddress(tabHere(), book) });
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
