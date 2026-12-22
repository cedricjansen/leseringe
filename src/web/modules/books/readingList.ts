import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../../core/api.ts';
import { goToTab } from '../../core/navigate.ts';
import { useSession } from '../../core/session.ts';
import { offerLater, offerNext, onBooksChanged, type NextBook } from './data.ts';

interface Person {
  readonly id: string;
  readonly displayName: string;
}

/** FR-LIST-001: a book on the user's own reading list, as the server sends it. */
export interface ListEntry {
  readonly id: string;
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  readonly ring: string | null;
  readonly country: string | null;
  readonly pages: number | null;
  readonly note: string | null;
  readonly from: Person | null;
  readonly also: readonly Person[];
  readonly readAt: string | null;
}

export interface ReadingList {
  readonly entries: readonly ListEntry[];
  /** FR-LIST-005: ticked off, without counting. */
  readonly read: readonly ListEntry[];
  /** FR-LIST-006: the rings filled this season. */
  readonly rings: readonly string[];
  readonly failed: boolean;
}

/** One list for the whole app, so every bookmark and the profile agree. */
let shown: { readonly user: string; readonly list: ReadingList } | null = null;
let owner: string | null = null;
let asked = 0;
const listeners = new Set<() => void>();

async function load(): Promise<void> {
  const user = owner;
  if (!user) return;
  const ask = ++asked;
  const result = await api<{ entries: ListEntry[]; rings: string[] }>('GET', 'books/list').catch(() => null);
  if (ask !== asked || user !== owner) return;
  if (result?.ok) {
    const { entries, rings } = result.data;
    shown = { user, list: { entries: entries.filter((e) => e.readAt === null), read: entries.filter((e) => e.readAt !== null), rings, failed: false } };
  } else if (shown?.user !== user) shown = { user, list: { entries: [], read: [], rings: [], failed: true } };
  for (const listener of listeners) listener();
}

let stopWatching: (() => void) | null = null;
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // FR-LIST-004: a started book leaves the list; a pull asks again (NFR-UX-009).
  stopWatching ??= onBooksChanged(() => void load());
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopWatching?.();
      stopWatching = null;
      // Changes nobody watches are missed: the next screen asks again.
      owner = null;
    }
  };
}

/** The signed-in user's reading list; null until it has arrived. */
export function useReadingList(): ReadingList | null {
  const { user } = useSession();
  const current = useSyncExternalStore(subscribe, () => shown);
  useEffect(() => {
    if (owner === user.id) return;
    owner = user.id;
    void load();
  }, [user.id]);
  return current?.user === user.id ? current.list : null;
}

export interface NewEntry {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl?: string | null;
  /** FR-BOOK-018: no cover is wanted, also not a photo from one's groups. */
  readonly noCover?: boolean;
  readonly isbn?: string | null;
  readonly ring?: string | null;
  readonly country?: string | null;
  readonly pages?: number | null;
  readonly note?: string | null;
  /** FR-LIST-002: whose book it was. */
  readonly from?: string | null;
}

/** FR-LIST-002, FR-LIST-003: puts a book on the list. */
export async function addToList(entry: NewEntry): Promise<{ readonly id: string } | 'full' | 'failed'> {
  // Only what the list keeps: a bookmark hands over a whole book. Unknown fields stay out.
  const { title, author, coverUrl, isbn, ring, country, pages, note, from } = entry;
  const kept = { title, author, coverUrl, isbn, ring, country, pages, note, from };
  const known = Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== null && value !== undefined && value !== ''));
  const result = await api<{ error?: string; id: string }>('POST', 'books/list', entry.noCover ? { ...known, coverUrl: null } : known).catch(() => null);
  if (!result?.ok) return result?.data.error === 'list_full' ? 'full' : 'failed';
  await load();
  return { id: result.data.id };
}

async function change(method: 'PUT' | 'DELETE', path: string, body?: object): Promise<boolean> {
  const result = await api(method, `books/list/${path}`, body).catch(() => null);
  await load();
  return result?.ok === true;
}
export const removeById = (id: string) => change('DELETE', id);
export const tickOff = (entry: ListEntry, read: boolean) => change('PUT', `${entry.id}/read`, { read });
export const saveNote = (entry: ListEntry, note: string) => change('PUT', entry.id, { note });

/** An entry taken off, to be put back by "Undo". */
export const again = (entry: ListEntry): NewEntry => ({
  title: entry.title,
  author: entry.author,
  coverUrl: entry.coverUrl,
  isbn: entry.isbn,
  ring: entry.ring,
  country: entry.country,
  pages: entry.pages,
  note: entry.note,
  from: entry.from?.id ?? null,
});

/** FR-LIST-004: an entry as the Add screen takes it, with everything known filled in. */
export const nextOf = (entry: ListEntry, read = false): NextBook => ({
  title: entry.title,
  author: entry.author ?? '',
  coverUrl: entry.coverUrl,
  isbn: entry.isbn,
  entry: entry.id,
  ring: entry.ring,
  country: entry.country,
  pages: entry.pages,
  read,
});
export function startEntry(entry: ListEntry, read = false): void {
  offerNext(nextOf(entry, read));
  goToTab('add');
}

/** FR-LIST-003: the Add screen, to put a book on the list. */
export function addForLater(): void {
  offerLater();
  goToTab('add');
}

/** FR-LIST-006: whether the book would fill a ring still empty this season. */
export const fillsRing = (entry: Pick<ListEntry, 'ring'>, rings: readonly string[]): boolean => entry.ring !== null && !rings.includes(entry.ring);
