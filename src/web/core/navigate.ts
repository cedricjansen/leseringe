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

/** Opens a book's page over the current tab; Back returns to where it was opened. */
export function openBook(book: BookRef): void {
  const tab = window.location.pathname.split('/').filter(Boolean)[0] ?? 'activity';
  window.history.pushState({ book: true }, '', bookAddress(tab, book));
  window.dispatchEvent(new PopStateEvent('popstate'));
}
