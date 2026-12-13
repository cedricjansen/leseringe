import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { LIMITS, text } from '../../core/security/text.ts';
import { booksOf, startBook } from './db/books.ts';
import { COUNTRIES, isCountryOf, RINGS, type Ring } from './regions.ts';
import { COVER_REQUEST, isAllowedCover, searchBooks, type Fetch, type Found } from './sources.ts';

export interface BookRouteOptions {
  readonly fetch: Fetch;
  /** FR-BOOK-002: searches per address and minute; covers are asked more often. */
  readonly searchesPerMinute: number;
  readonly search: boolean;
}

/** Covers kept in memory, so the services are not asked again for every screen. */
class CoverCache {
  readonly #entries = new Map<string, { contentType: string; body: Buffer }>();
  readonly #max: number;
  constructor(max: number) {
    this.#max = max;
  }
  get(key: string) {
    const entry = this.#entries.get(key);
    if (entry) {
      this.#entries.delete(key);
      this.#entries.set(key, entry);
    }
    return entry;
  }
  set(key: string, entry: { contentType: string; body: Buffer }) {
    this.#entries.set(key, entry);
    while (this.#entries.size > this.#max) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#entries.delete(oldest);
    }
  }
}

const ring = z.enum(RINGS);

/** Searches kept for a while, so typing back and forth or a second reader asks the services once. */
class SearchCache {
  readonly #entries = new Map<string, { at: number; results: Found[] }>();
  readonly #max: number;
  readonly #ttlMs: number;
  constructor(max: number, ttlMs: number) {
    this.#max = max;
    this.#ttlMs = ttlMs;
  }
  static key(query: string): string {
    return query.toLocaleLowerCase().replace(/\s+/gu, ' ').trim();
  }
  get(query: string, now: number): Found[] | undefined {
    const key = SearchCache.key(query);
    const entry = this.#entries.get(key);
    if (!entry || now - entry.at > this.#ttlMs) return undefined;
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.results;
  }
  set(query: string, results: Found[], now: number): void {
    this.#entries.set(SearchCache.key(query), { at: now, results });
    while (this.#entries.size > this.#max) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#entries.delete(oldest);
    }
  }
}

/** Books: search, covers, and starting a book (T10). */
export function bookRoutes(scope: FastifyInstance, ctx: ModuleContext, options: BookRouteOptions): void {
  const covers = new CoverCache(200);
  const searches = new SearchCache(500, 30 * 60_000);
  const me = (request: { actorId?: string | null }) => request.actorId ?? '';

  // FR-MAP-005: the countries each ring offers; names come from the browser.
  scope.get('/regions', { config: { permission: 'signedIn', audit: false } }, async () => ({ rings: RINGS, countries: COUNTRIES }));

  // FR-BOOK-002: search by title or author; the services see only the words searched for.
  scope.get(
    '/search',
    {
      config: { permission: 'signedIn', audit: false, rateLimit: { max: options.searchesPerMinute, timeWindow: 60_000 } },
      schema: { querystring: z.strictObject({ q: text(LIMITS.title, { min: 2 }) }) },
    },
    async (request) => {
      if (!options.search) return { results: [], failed: true };
      const { q } = request.query as { q: string };
      const known = searches.get(q, Date.now());
      if (known) return { results: known, failed: false };
      const answer = await searchBooks(q, options.fetch);
      // Only real answers are kept; after a failure the next search asks again.
      if (!answer.failed) searches.set(q, answer.results, Date.now());
      return answer;
    },
  );

  // NFR-SEC-011, NFR-SEC-019: covers come through the app, only from the allowed services, so the
  // reader's device never talks to them and the page needs no outside images.
  scope.get(
    '/cover',
    {
      config: { permission: 'signedIn', audit: false, rateLimit: { max: options.searchesPerMinute * 10, timeWindow: 60_000 } },
      schema: { querystring: z.strictObject({ src: z.string().max(300) }) },
    },
    async (request, reply) => {
      const { src } = request.query as { src: string };
      if (!isAllowedCover(src)) return reply.code(400).send({ error: 'invalid_input' });
      let cover = covers.get(src);
      if (!cover) {
        try {
          cover = await options.fetch(src, COVER_REQUEST);
        } catch {
          return reply.code(404).send({ error: 'not_found' });
        }
        covers.set(src, cover);
      }
      return reply
        .header('content-type', cover.contentType)
        .header('cache-control', 'private, max-age=604800, immutable')
        .header('content-security-policy', "default-src 'none'; sandbox")
        .send(cover.body);
    },
  );

  // FR-BOOK-001, FR-BOOK-003, FR-RING-001: title and ring are enough; the rest is optional.
  scope.post(
    '/',
    {
      config: { permission: 'signedIn', audit: { action: 'books.start' } },
      schema: {
        body: z.strictObject({
          title: text(LIMITS.title),
          author: text(LIMITS.author, { min: 0 }).optional(),
          coverUrl: z.string().max(300).refine(isAllowedCover, 'Not an allowed cover.').optional(),
          ring,
          country: z.string().regex(/^[A-Z]{2}$/).optional(),
        }),
      },
    },
    async (request, reply) => {
      const body = request.body as { title: string; author?: string; coverUrl?: string; ring: Ring; country?: string };
      // FR-MAP-005: a country within the ring's continent, or none.
      if (body.country !== undefined && !isCountryOf(body.ring, body.country)) return reply.code(400).send({ error: 'invalid_input' });
      const book = await startBook(ctx.db, me(request), {
        title: body.title,
        author: body.author || null,
        coverUrl: body.coverUrl ?? null,
        ring: body.ring,
        country: body.country ?? null,
      });
      return reply.code(201).send({ book });
    },
  );

  // FR-BOOK-005: all of one's books; several may be started at once.
  scope.get('/mine', { config: { permission: 'signedIn', audit: false } }, async (request) => ({ books: await booksOf(ctx.db, me(request)) }));
}
