import { fetchAllowed, type OutboundRequest } from '../../core/net/outbound.ts';
import { cleanText, LIMITS } from '../../core/security/text.ts';

/** A search result, ready to prefill a new book (FR-BOOK-002). */
export interface Found {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly year: number | null;
  readonly source: 'openlibrary' | 'googlebooks';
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
const SEARCH_HOSTS = ['openlibrary.org', 'www.googleapis.com'];

export const SEARCH_REQUEST: OutboundRequest = { allowHosts: SEARCH_HOSTS, accept: 'json', maxBytes: 1_000_000, timeoutMs: 5000 };
export const COVER_REQUEST: OutboundRequest = { allowHosts: COVER_HOSTS, accept: 'image', maxBytes: 500_000, timeoutMs: 5000 };

export type Fetch = typeof fetchAllowed;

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
    return [{ title, author: authors(doc['author_name']), coverUrl: coverUrl && isAllowedCover(coverUrl) ? coverUrl : null, year: typeof year === 'number' ? year : null, source: 'openlibrary' as const }];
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
    return [{ title, author: authors(info['authors']), coverUrl: coverUrl && isAllowedCover(coverUrl) ? coverUrl : null, year: Number.isFinite(year) ? year : null, source: 'googlebooks' as const }];
  });
}

/**
 * FR-BOOK-002: Open Library first, then Google Books. failed is true only when both could not be
 * asked; then the app offers the custom entry (FR-BOOK-003).
 */
/** How long Open Library has before Google Books is asked as well. */
export const HEDGE_MS = 1200;

/**
 * FR-BOOK-002: Open Library first. If it fails, finds nothing, or has not answered after
 * HEDGE_MS, Google Books is asked too, and the first answer with books wins. `failed` only
 * when both services failed, so the reader is pointed to the own entry.
 */
export async function searchBooks(query: string, fetch: Fetch = fetchAllowed, hedgeMs = HEDGE_MS): Promise<{ results: Found[]; failed: boolean }> {
  const q = encodeURIComponent(query);
  const ask = async (url: string, parse: (body: unknown) => Found[]) => parse(JSON.parse((await fetch(url, SEARCH_REQUEST)).body.toString('utf8')));
  const openLibrary = () =>
    ask(`https://openlibrary.org/search.json?q=${q}&fields=title,author_name,cover_i,first_publish_year&limit=${String(MAX_RESULTS)}`, parseOpenLibrary);
  const googleBooks = () =>
    ask(
      `https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=${String(MAX_RESULTS)}&printType=books&fields=items(id,volumeInfo(title,authors,imageLinks/thumbnail,publishedDate))`,
      parseGoogleBooks,
    );

  return new Promise((resolve) => {
    let failures = 0;
    let settled = 0;
    let fallback: Promise<void> | null = null;
    const finish = (results: Found[], failed: boolean) => {
      clearTimeout(timer);
      resolve({ results, failed });
    };
    const done = (results: Found[] | null, isFallback: boolean) => {
      settled++;
      if (results === null) failures++;
      if (results && results.length > 0) return finish(results, false);
      if (!isFallback) startFallback();
      if (settled === 2) finish([], failures === 2);
    };
    const startFallback = () => {
      if (fallback) return;
      clearTimeout(timer);
      fallback = googleBooks().then(
        (results) => done(results, true),
        () => done(null, true),
      );
    };
    // The functions above run only after this is set.
    const timer = setTimeout(startFallback, hedgeMs);
    void openLibrary().then(
      (results) => done(results, false),
      () => done(null, false),
    );
  });
}
