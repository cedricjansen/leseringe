import { cleanText } from '../../core/security/text.ts';
import { normalIsbn, SEARCH_REQUEST, type Fetch } from './sources.ts';

/**
 * FR-PAGE-002: what the book services say about a book. Every field may be missing; the page
 * leaves out what is missing. All text is cleaned and shown as text only (NFR-SEC-003).
 */
export interface BookDetails {
  readonly year?: number;
  readonly publisher?: string;
  readonly pages?: number;
  /** Language code as the service gives it, e.g. "en" or "de". */
  readonly language?: string;
  readonly isbn?: string;
  /** Paragraphs of the description, without markup. */
  readonly description?: readonly string[];
  readonly subjects?: readonly string[];
}

/** FR-BOOK-017: the most pages a book may have. */
export const MAX_PAGES = 20_000;
const MAX_DESCRIPTION = 2000;
const MAX_PARAGRAPHS = 8;
const MAX_SUBJECTS = 8;

function short(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = Array.from(cleanText(value)).slice(0, max).join('').trim();
  return text || undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** A service's description, often with HTML, as plain paragraphs. */
export function plainParagraphs(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .slice(0, MAX_DESCRIPTION * 3)
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name] ?? '');
  const paragraphs: string[] = [];
  let left = MAX_DESCRIPTION;
  for (const raw of text.split(/\n+/)) {
    if (paragraphs.length >= MAX_PARAGRAPHS || left <= 0) break;
    const paragraph = Array.from(cleanText(raw)).slice(0, left).join('').trim();
    if (!paragraph) continue;
    paragraphs.push(paragraph);
    left -= Array.from(paragraph).length;
  }
  return paragraphs.length > 0 ? paragraphs : undefined;
}

function subjects(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found = new Map<string, string>();
  for (const item of value.slice(0, 50)) {
    // Google gives "Fiction / Literary"; the last part says most.
    const text = typeof item === 'string' ? short(item.split(' / ').at(-1), 60) : undefined;
    if (text && !found.has(text.toLowerCase())) found.set(text.toLowerCase(), text);
    if (found.size >= MAX_SUBJECTS) break;
  }
  return found.size > 0 ? [...found.values()] : undefined;
}

const positive = (value: unknown, max: number) => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max ? value : undefined);
const language = (value: unknown) => (typeof value === 'string' && /^[a-z]{2,3}$/.test(value) ? value : undefined);

/** Leaves out the fields that are missing, so the stored answer stays small. */
function defined(details: Record<string, unknown>): BookDetails {
  return Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)) as BookDetails;
}

/** Google Books' answer for one volume search: the first volume. */
export function parseGoogleDetails(data: unknown): BookDetails | null {
  const items = (data as { items?: unknown })?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const info = ((items[0] as { volumeInfo?: Record<string, unknown> }).volumeInfo ?? {});
  const year = typeof info['publishedDate'] === 'string' ? Number(/^\d{4}/.exec(info['publishedDate'])?.[0]) : NaN;
  const ids = Array.isArray(info['industryIdentifiers']) ? (info['industryIdentifiers'] as { identifier?: unknown }[]).map((i) => normalIsbn(i.identifier)) : [];
  const isbn = ids.find((i) => i?.length === 13) ?? ids.find((i) => i !== null) ?? undefined;
  return defined({
    year: positive(year, 3000),
    publisher: short(info['publisher'], 100),
    pages: positive(info['pageCount'], MAX_PAGES),
    language: language(info['language']),
    isbn: isbn ?? undefined,
    description: plainParagraphs(info['description']),
    subjects: subjects(info['categories']),
  });
}

/** Open Library's search answer: the first book, for what Google Books did not have. */
export function parseOpenLibraryDetails(data: unknown): BookDetails | null {
  const docs = (data as { docs?: unknown })?.docs;
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const doc = docs[0] as Record<string, unknown>;
  const publishers = Array.isArray(doc['publisher']) ? doc['publisher'] : [];
  const languages = Array.isArray(doc['language']) ? doc['language'] : [];
  return defined({
    year: positive(doc['first_publish_year'], 3000),
    publisher: short(publishers[0], 100),
    pages: positive(doc['number_of_pages_median'], MAX_PAGES),
    language: languages.length === 1 ? OPEN_LIBRARY_LANGUAGES[String(languages[0])] : undefined,
    subjects: subjects(doc['subject']),
  });
}

/** Open Library names languages with three letters; the page names the common ones. */
const OPEN_LIBRARY_LANGUAGES: Record<string, string> = { eng: 'en', ger: 'de', fre: 'fr', spa: 'es', ita: 'it', por: 'pt', dut: 'nl', jpn: 'ja', chi: 'zh', rus: 'ru', swe: 'sv', nor: 'no', dan: 'da', pol: 'pl', tur: 'tr', ara: 'ar' };

/**
 * FR-PAGE-002: the details of a book, by ISBN, else by title and author. Empty if nothing is
 * found; `failed` when a service could not be asked, so the answer is not kept.
 */
export async function fetchDetails(book: { isbn: string | null; title: string; author: string | null }, fetch: Fetch): Promise<{ details: BookDetails; failed: boolean }> {
  const quote = (text: string) => `"${text.replace(/"/g, '')}"`;
  const google = book.isbn ? `isbn:${book.isbn}` : `intitle:${quote(book.title)}${book.author ? `+inauthor:${quote(book.author.split(',')[0] ?? '')}` : ''}`;
  const openLibrary = book.isbn ? `isbn=${book.isbn}` : `title=${encodeURIComponent(book.title)}${book.author ? `&author=${encodeURIComponent(book.author.split(',')[0] ?? '')}` : ''}`;
  let failures = 0;
  const ask = async <T>(url: string, parse: (body: unknown) => T | null): Promise<T | null> => {
    try {
      return parse(JSON.parse((await fetch(url, SEARCH_REQUEST)).body.toString('utf8')));
    } catch {
      failures++;
      return null;
    }
  };
  const [fromGoogle, fromOpenLibrary] = await Promise.all([
    ask(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(google).replace(/%2B/g, '+')}&maxResults=1&printType=books&fields=items(volumeInfo(publishedDate,publisher,pageCount,language,industryIdentifiers,description,categories))`,
      parseGoogleDetails,
    ),
    ask(`https://openlibrary.org/search.json?${openLibrary}&limit=1&fields=first_publish_year,publisher,number_of_pages_median,language,subject`, parseOpenLibraryDetails),
  ]);
  // Google Books first; Open Library fills the gaps. The year is the first publication's.
  const details = defined({ ...fromOpenLibrary, ...fromGoogle, year: fromOpenLibrary?.year ?? fromGoogle?.year, isbn: book.isbn ?? fromGoogle?.isbn });
  // Kept only when both services answered; after a failure the next visit asks again.
  return { details, failed: failures > 0 };
}

/** The cache key of a book: its ISBN, else its cleaned title and author (FR-PAGE-007). */
export function detailsKey(book: { isbn: string | null; title: string; author: string | null }): string {
  if (book.isbn) return `isbn:${book.isbn}`;
  const clean = (text: string | null) => (text ?? '').toLowerCase().replace(/[\s\p{P}]+/gu, '').slice(0, 280);
  return `title:${clean(book.title)}|${clean(book.author)}`;
}
