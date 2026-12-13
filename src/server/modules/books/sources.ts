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
export async function searchBooks(query: string, fetch: Fetch = fetchAllowed): Promise<{ results: Found[]; failed: boolean }> {
  const q = encodeURIComponent(query);
  let failures = 0;
  try {
    const answer = await fetch(`https://openlibrary.org/search.json?q=${q}&fields=title,author_name,cover_i,first_publish_year&limit=${String(MAX_RESULTS)}`, SEARCH_REQUEST);
    const results = parseOpenLibrary(JSON.parse(answer.body.toString('utf8')));
    if (results.length > 0) return { results, failed: false };
  } catch {
    failures++;
  }
  try {
    const answer = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=${String(MAX_RESULTS)}&printType=books&fields=items(id,volumeInfo(title,authors,imageLinks/thumbnail,publishedDate))`,
      SEARCH_REQUEST,
    );
    return { results: parseGoogleBooks(JSON.parse(answer.body.toString('utf8'))), failed: false };
  } catch {
    failures++;
  }
  return { results: [], failed: failures === 2 };
}
