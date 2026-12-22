import { fetchAllowed, type OutboundRequest } from '../../core/net/outbound.ts';
import { cleanText, LIMITS } from '../../core/security/text.ts';

/** A search result, ready to prefill a new book (FR-BOOK-002). */
export interface Found {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly year: number | null;
  /** FR-PAGE-002, FR-PAGE-007: an ISBN of the book, digits only, when the service gives one. */
  readonly isbn: string | null;
  readonly source: 'openlibrary' | 'googlebooks' | 'crossref';
}

/**
 * An ISBN-10 or ISBN-13 with its check digit right, as digits only (an ISBN-10 may end in X);
 * null for anything else.
 */
export function normalIsbn(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const isbn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(isbn)) {
    const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    return sum % 10 === 0 ? isbn : null;
  }
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((total, digit, index) => total + (digit === 'X' ? 10 : Number(digit)) * (10 - index), 0);
    return sum % 11 === 0 ? isbn : null;
  }
  return null;
}

/** The first valid ISBN of a list, an ISBN-13 before an ISBN-10. */
function firstIsbn(values: unknown): string | null {
  if (!Array.isArray(values)) return null;
  const valid = values.slice(0, 50).map(normalIsbn).filter((v): v is string => v !== null);
  return valid.find((v) => v.length === 13) ?? valid[0] ?? null;
}

/**
 * NFR-SEC-011: the only cover addresses the app stores and loads, in one fixed form each. Anything
 * else from a search answer is dropped.
 */
const COVER_PATTERNS = [
  /^https:\/\/covers\.openlibrary\.org\/b\/id\/[1-9]\d{0,11}-M\.jpg$/,
  /^https:\/\/books\.google\.com\/books\/content\?id=[A-Za-z0-9_-]{6,20}&printsec=frontcover&img=1&zoom=1&source=gbs_api$/,
];

export function isAllowedCover(url: string): boolean {
  return COVER_PATTERNS.some((pattern) => pattern.test(url));
}

/** NFR-SEC-019: hosts a cover may come from, also after the services' own redirects. */
const COVER_HOSTS = ['covers.openlibrary.org', 'archive.org', /^ia\d{1,6}\.us\.archive\.org$/, 'books.google.com', 'books.googleusercontent.com'];
// FR-BOOK-011: Crossref for DOIs.
const SEARCH_HOSTS = ['openlibrary.org', 'www.googleapis.com', 'api.crossref.org'];

export const SEARCH_REQUEST: OutboundRequest = { allowHosts: SEARCH_HOSTS, accept: 'json', maxBytes: 1_000_000, timeoutMs: 5000 };
export const COVER_REQUEST: OutboundRequest = { allowHosts: COVER_HOSTS, accept: 'image', maxBytes: 500_000, timeoutMs: 5000 };

export type Fetch = typeof fetchAllowed;

/** The secret's name: a key of one's own for Google Books, whose limit without one is shared with everybody. */
export const GOOGLE_BOOKS_SECRET = 'GOOGLE_BOOKS_KEY';

/** FR-BOOK-011: asks the services, Google Books with the app's own key where there is one. */
export function fetchWithKey(key: string | undefined, fetch: Fetch = fetchAllowed): Fetch {
  const value = key?.trim();
  if (!value) return fetch;
  return (address, options, transport) => fetch(address, { ...options, key: { host: 'www.googleapis.com', header: 'x-goog-api-key', value } }, transport);
}

const MAX_RESULTS = 10;

/** Text from a service, cleaned and cut to the app's limits (NFR-SEC-003, NFR-SEC-004). */
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = Array.from(cleanText(value)).slice(0, max).join('').trim();
  return text || null;
}

const authors = (value: unknown) => (Array.isArray(value) ? clean(value.filter((a) => typeof a === 'string').slice(0, 3).join(', '), LIMITS.author) : null);

/** Open Library's search answer. */
export function parseOpenLibrary(data: unknown): Found[] {
  const docs = (data as { docs?: unknown })?.docs;
  if (!Array.isArray(docs)) return [];
  return docs.slice(0, MAX_RESULTS).flatMap((doc: Record<string, unknown>) => {
    const title = clean(doc['title'], LIMITS.title);
    if (!title) return [];
    const cover = doc['cover_i'];
    const coverUrl = typeof cover === 'number' && Number.isSafeInteger(cover) && cover > 0 ? `https://covers.openlibrary.org/b/id/${String(cover)}-M.jpg` : null;
    const year = doc['first_publish_year'];
    return [
      {
        title,
        author: authors(doc['author_name']),
        coverUrl: coverUrl && isAllowedCover(coverUrl) ? coverUrl : null,
        year: typeof year === 'number' ? year : null,
        isbn: firstIsbn(doc['isbn']),
        source: 'openlibrary' as const,
      },
    ];
  });
}

/** Google Books' search answer. */
export function parseGoogleBooks(data: unknown): Found[] {
  const items = (data as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  return items.slice(0, MAX_RESULTS).flatMap((item: { id?: unknown; volumeInfo?: Record<string, unknown> }) => {
    const info = item.volumeInfo ?? {};
    const title = clean(info['title'], LIMITS.title);
    if (!title) return [];
    const links = info['imageLinks'] as { thumbnail?: unknown } | undefined;
    const coverUrl =
      typeof item.id === 'string' && typeof links?.thumbnail === 'string'
        ? `https://books.google.com/books/content?id=${item.id}&printsec=frontcover&img=1&zoom=1&source=gbs_api`
        : null;
    const year = typeof info['publishedDate'] === 'string' ? Number(/^\d{4}/.exec(info['publishedDate'])?.[0]) : NaN;
    const identifiers = Array.isArray(info['industryIdentifiers']) ? (info['industryIdentifiers'] as { identifier?: unknown }[]).map((i) => i.identifier) : [];
    return [
      {
        title,
        author: authors(info['authors']),
        coverUrl: coverUrl && isAllowedCover(coverUrl) ? coverUrl : null,
        year: Number.isFinite(year) ? year : null,
        isbn: firstIsbn(identifiers),
        source: 'googlebooks' as const,
      },
    ];
  });
}

/** FR-BOOK-010: what was typed: an ISBN, a DOI, or words. */
export type Query =
  | { readonly kind: 'isbn'; readonly isbn: string }
  | { readonly kind: 'badIsbn' }
  | { readonly kind: 'doi'; readonly doi: string }
  | { readonly kind: 'text'; readonly text: string };

/** A DOI, also as a doi.org link or with "doi:" in front. */
const DOI = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S{1,200})$/i;

/**
 * FR-BOOK-010: an ISBN-10 or ISBN-13, with or without hyphens and spaces, is looked up as one;
 * one whose check digit is wrong is named so. A DOI goes to Crossref. Anything else is words.
 */
export function readQuery(query: string): Query {
  const text = query.trim();
  const digits = text.replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:\d{9}[\dX]|\d{13})$/.test(digits) && /^[\d\sX-]+$/i.test(text)) {
    const isbn = normalIsbn(digits);
    return isbn ? { kind: 'isbn', isbn } : { kind: 'badIsbn' };
  }
  const doi = DOI.exec(text)?.[1];
  if (doi) return { kind: 'doi', doi: doi.toLowerCase() };
  return { kind: 'text', text };
}

/** Crossref's answer for one DOI (FR-BOOK-011). */
export function parseCrossref(data: unknown): Found[] {
  const work = (data as { message?: Record<string, unknown> })?.message;
  if (!work || typeof work !== 'object') return [];
  const titles = work['title'];
  const title = clean(Array.isArray(titles) ? titles[0] : titles, LIMITS.title);
  if (!title) return [];
  const people = Array.isArray(work['author']) ? (work['author'] as { given?: unknown; family?: unknown; name?: unknown }[]) : [];
  const names = people.map((p) => (typeof p.name === 'string' ? p.name : [p.given, p.family].filter((x) => typeof x === 'string').join(' '))).filter(Boolean);
  const dates = (work['issued'] as { 'date-parts'?: unknown } | undefined)?.['date-parts'];
  const year = Array.isArray(dates) && Array.isArray(dates[0]) ? dates[0][0] : null;
  return [{ title, author: authors(names), coverUrl: null, year: typeof year === 'number' ? year : null, isbn: firstIsbn(work['ISBN']), source: 'crossref' }];
}

/** The most results shown after merging (FR-BOOK-011). */
const MAX_MERGED = 12;

const plain = (text: string | null) =>
  (text ?? '')
    .toLocaleLowerCase('en')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** The same book from two services: one ISBN, or the same title by the same first author. */
const sameBook = (a: Found, b: Found) =>
  (a.isbn !== null && a.isbn === b.isbn) || (plain(a.title) === plain(b.title) && plain(a.author?.split(',')[0] ?? null) === plain(b.author?.split(',')[0] ?? null));

/**
 * FR-BOOK-011: the services' results, taken in turn (first of each, then second of each), each
 * book once. A book found twice keeps the first answer and takes what it lacks from the other.
 */
export function mergeResults(lists: readonly (readonly Found[])[]): Found[] {
  const merged: Found[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const list of lists) {
      const found = list[rank];
      if (!found) continue;
      const index = merged.findIndex((m) => sameBook(m, found));
      const known = merged[index];
      if (known) merged[index] = { ...known, author: known.author ?? found.author, coverUrl: known.coverUrl ?? found.coverUrl, year: known.year ?? found.year, isbn: known.isbn ?? found.isbn };
      else merged.push(found);
    }
  }
  return merged.slice(0, MAX_MERGED);
}

/** How long, after the first service found books, the others still have to add theirs. */
export const GRACE_MS = 500;

interface Answer {
  results: Found[];
  failed: boolean;
  incomplete?: true;
}

/**
 * FR-BOOK-009, FR-BOOK-011: asks the services at once and answers when all have answered, or
 * GRACE_MS after the first found books, so a slow or failing service never holds up the others.
 * `failed` only when every service failed, so the reader is pointed to the own entry; `incomplete`
 * when nothing was found but a service did not answer, so the book may exist all the same.
 */
function gather(asks: readonly (() => Promise<Found[]>)[], graceMs: number): Promise<Answer> {
  return new Promise((resolve) => {
    const answers: (Found[] | null | undefined)[] = asks.map(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const results = mergeResults(answers.map((a) => a ?? []));
      const failed = answers.every((a) => a === null);
      resolve({ results, failed, ...(!failed && results.length === 0 && answers.includes(null) ? { incomplete: true } : {}) });
    };
    const settle = () => {
      if (answers.every((a) => a !== undefined)) finish();
      else if (timer === undefined && answers.some((a) => a && a.length > 0)) timer = setTimeout(finish, graceMs);
    };
    asks.forEach((ask, index) => {
      void ask().then(
        (found) => {
          answers[index] = found;
          settle();
        },
        () => {
          answers[index] = null;
          settle();
        },
      );
    });
  });
}

/**
 * FR-BOOK-002, FR-BOOK-009 to FR-BOOK-011: words and ISBNs go to Open Library and Google Books
 * together, a DOI to Crossref (with the cover from Open Library when the work has an ISBN). An
 * ISBN with a wrong check digit asks nobody. The services see only what was searched for.
 */
export async function searchBooks(query: string, fetch: Fetch = fetchAllowed, graceMs = GRACE_MS): Promise<Answer> {
  const read = readQuery(query);
  if (read.kind === 'badIsbn') return { results: [], failed: false };
  const ask = async (url: string, parse: (body: unknown) => Found[]) => parse(JSON.parse((await fetch(url, SEARCH_REQUEST)).body.toString('utf8')));
  const openLibrary = (q: string) =>
    ask(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=title,author_name,cover_i,first_publish_year,isbn&limit=${String(MAX_RESULTS)}`, parseOpenLibrary);
  const googleBooks = (q: string) =>
    ask(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${String(MAX_RESULTS)}&printType=books&fields=items(id,volumeInfo(title,authors,imageLinks/thumbnail,publishedDate,industryIdentifiers))`,
      parseGoogleBooks,
    );
  if (read.kind === 'doi') {
    const crossref = async () => {
      const found = await ask(`https://api.crossref.org/works/${read.doi.split('/').map(encodeURIComponent).join('/')}`, parseCrossref);
      const isbn = found[0]?.isbn;
      if (!isbn) return found;
      const covers = await openLibrary(`isbn:${isbn}`).catch(() => []);
      return mergeResults([found, covers.filter((c) => c.isbn === isbn).slice(0, 1)]);
    };
    return gather([crossref], graceMs);
  }
  const q = read.kind === 'isbn' ? `isbn:${read.isbn}` : read.text;
  return gather([() => openLibrary(q), () => googleBooks(q)], graceMs);
}
