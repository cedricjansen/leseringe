import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { readSecret } from '../../core/secrets.ts';
import { fillMissingPages } from './pages.ts';
import { bookRoutes } from './routes.ts';
import { fetchWithKey, GOOGLE_BOOKS_SECRET } from './sources.ts';

/** FR-BOOK-011: optional: without the secret, Google Books is asked without a key. */
const askServices = () => fetchWithKey(readSecret(GOOGLE_BOOKS_SECRET));

export { booksOf, filledRings, seasonBooks, type Book, type MapBook } from './db/books.ts';
export { currentSeason, FIRST_SEASON, seasonOf } from './seasons.ts';
export { COUNTRIES, RINGS, type Ring } from './regions.ts';

/** Books: search, custom entry, ring and country (T10). Routes under /api/books. */
export const booksModule = defineModule({
  name: 'books',
  dependsOn: ['auth', 'groups'],
  settings: z.strictObject({
    /** FR-BOOK-002: search Open Library and Google Books. Off, only the custom entry is offered. */
    search: z.boolean().default(true),
    /** Searches per address and minute. */
    searchesPerMinute: z.number().int().min(1).max(10_000).default(30),
  }),
  routes: (scope, ctx) => bookRoutes(scope, ctx as never, { fetch: askServices(), search: ctx.settings.search, searchesPerMinute: ctx.settings.searchesPerMinute }),
  // FR-STATS-002: page counts of books added before they were asked for. A few at a time.
  jobs: (ctx) =>
    ctx.settings.search ? [{ name: 'page-counts', intervalMs: 10 * 60_000, runOnStart: true, run: async () => void (await fillMissingPages(ctx.db, askServices())) }] : [],
});
