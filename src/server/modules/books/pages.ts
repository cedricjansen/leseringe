import type { Queryable } from '../../core/db/pool.ts';
import { cachedDetails, booksWithoutPages, saveDetails, savePages } from './db/pages.ts';
import { detailsKey, fetchDetails, type BookDetails } from './details.ts';
import type { Fetch } from './sources.ts';

export { MAX_PAGES } from './details.ts';

const DAY = 24 * 60 * 60_000;
/** FR-PAGE-002: details are kept a month; a day when nothing was found. */
const KEEP_MS = 30 * DAY;
/** The most books whose pages are looked up in one run, so the services are asked gently. */
export const BOOKS_PER_RUN = 10;

export interface DetailsOf {
  readonly title: string;
  readonly author: string | null;
  readonly isbn: string | null;
}

/** FR-PAGE-002: a book's details, kept ones first, else from the book services. */
export async function detailsOf(db: Queryable, book: DetailsOf, fetch: Fetch): Promise<BookDetails> {
  const key = detailsKey(book);
  const known = await cachedDetails(db, key, KEEP_MS, DAY);
  if (known) return known as BookDetails;
  const answer = await fetchDetails(book, fetch);
  if (!answer.failed) await saveDetails(db, key, answer.details);
  return answer.details;
}

/**
 * FR-STATS-002: looks up the page counts of books that have none, a few at a time. A book the
 * services know no count for is asked about again after a month. Answers how many it filled in.
 */
export async function fillMissingPages(db: Queryable, fetch: Fetch): Promise<number> {
  let filled = 0;
  let asked = 0;
  for (const book of await booksWithoutPages(db)) {
    const key = detailsKey(book);
    let details = (await cachedDetails(db, key, KEEP_MS, KEEP_MS)) as BookDetails | null;
    if (!details) {
      if (asked >= BOOKS_PER_RUN) continue;
      asked++;
      const answer = await fetchDetails(book, fetch);
      if (!answer.failed) await saveDetails(db, key, answer.details);
      details = answer.details;
    }
    if (details.pages !== undefined) filled += await savePages(db, book.id, details.pages);
  }
  return filled;
}
