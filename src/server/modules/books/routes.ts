import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { withTransaction } from '../../core/db/pool.ts';
import type { ModuleContext } from '../../core/module.ts';
import { id, LIMITS, text } from '../../core/security/text.ts';
import { findUser } from '../auth/index.ts';
import { findMembership, listMemberships, peopleOf, sharesGroup } from '../groups/index.ts';
import { borderOf, insideCountry } from './borders.ts';
import { BOARD_FILTERS, boardEvents, booksOf, deleteBook, editBook, filledRings, finishBook, finishedByRing, finishedCounts, mapBooks, ownBook, parseCursor, placePin, profileBooks, setCover, startBook, suggestions, unfinishBook } from './db/books.ts';
import { cover, coverRoutes, coverToKeep, type CoverRouteOptions } from './cover-routes.ts';
import { dropCover, sharedCover } from './db/covers.ts';
import { hasUnseen, markSeen } from './db/seen.ts';
import {
  addComment,
  addCommentReaction,
  adminOver,
  commentCounts,
  commentOf,
  deleteComment,
  editComment,
  mentionable,
  removeCommentReaction,
  saveMentions,
  threadOf,
} from './db/comments.ts';
import { ENTRY_KINDS, addReaction, entryOf, reactionsOf, removeReaction, type EntryKind } from './db/reactions.ts';
import { isEmoji, MAX_EMOJI_LENGTH } from './emoji.ts';
import { currentSeason, FIRST_SEASON, seasonsUntil } from './seasons.ts';
import { COUNTRIES, isCountryOf, RINGS, type Ring } from './regions.ts';
import { detailsOf, MAX_PAGES } from './pages.ts';
import { bookPage, type NamedBook } from './db/pages.ts';
import { sharedList, takeStarted, wantedBy } from './db/reading-list.ts';
import { readingListRoutes } from './reading-list-routes.ts';
import { COVER_REQUEST, isAllowedCover, normalIsbn, searchBooks, type Fetch, type Found } from './sources.ts';

export interface BookRouteOptions extends CoverRouteOptions {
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

  readingListRoutes(scope, ctx);
  coverRoutes(scope, ctx, options);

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
      if (!answer.failed && !answer.incomplete) searches.set(q, answer.results, Date.now());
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

  const pages = z.number().int().min(1).max(MAX_PAGES);
  const rating = z.number().int().min(1).max(5);
  const review = text(LIMITS.review);

  // FR-BOOK-001, FR-BOOK-003, FR-RING-001: title, ring, country (FR-BOOK-016) and pages
  // (FR-BOOK-017) are needed; author, cover and ISBN are optional.
  scope.post(
    '/',
    {
      config: { permission: 'signedIn', audit: { action: 'books.start' } },
      schema: {
        body: z.strictObject({
          title: text(LIMITS.title),
          author: text(LIMITS.author, { min: 0 }).optional(),
          // FR-BOOK-018: null when none is wanted, also not a photo from one's groups.
          coverUrl: cover.nullable().optional(),
          ring,
          country: z.string().regex(/^[A-Z]{2}$/),
          // FR-BOOK-017: left out when the book services know it; asked of the reader when they do not.
          pages: pages.optional(),
          // FR-PAGE-002: from the search result, checked like any ISBN.
          isbn: z.string().max(17).refine((v) => normalIsbn(v) !== null, 'Not an ISBN.').optional(),
          // FR-LIST-004: the entry of the reading list it came from.
          listEntry: id.optional(),
          // FR-LIST-005: read already, so finished at once.
          finished: z.strictObject({ rating: rating.optional(), review: review.optional() }).optional(),
        }),
      },
    },
    async (request, reply) => {
      const body = request.body as { title: string; author?: string; coverUrl?: string | null; ring: Ring; country: string; pages?: number; isbn?: string; listEntry?: string; finished?: { rating?: number; review?: string } };
      // FR-MAP-005: a country within the ring's continent.
      if (!isCountryOf(body.ring, body.country)) return reply.code(400).send({ error: 'invalid_input' });
      const named = { title: body.title, author: body.author || null, isbn: body.isbn === undefined ? null : normalIsbn(body.isbn) };
      const count = body.pages ?? (options.search ? (await detailsOf(ctx.db, named, options.fetch)).pages : undefined);
      if (count === undefined) return reply.code(422).send({ error: 'pages_needed' });
      const { finished } = body;
      const coverUrl = await coverToKeep(ctx.db, me(request), named, body.coverUrl);
      const book = await withTransaction(ctx.db, async (tx) => {
        const added = await startBook(
          tx,
          me(request),
          { ...named, coverUrl, ring: body.ring, country: body.country, pages: count },
          finished ? { rating: finished.rating ?? null, review: finished.review ?? null } : null,
        );
        await takeStarted(tx, me(request), named, body.listEntry ?? null);
        return added;
      });
      // FR-NOTIF-001, when notifications are on: the reader's groups hear of it.
      if (finished) ctx.services.notifier?.finished(me(request), book);
      else ctx.services.notifier?.started(me(request), book);
      return reply.code(201).send({ book });
    },
  );

  // FR-BOOK-005: all of one's books; several may be started at once.
  scope.get('/mine', { config: { permission: 'signedIn', audit: false } }, async (request) => ({ books: await booksOf(ctx.db, me(request)) }));

  // FR-PAGE-001, FR-PAGE-003, FR-PAGE-004, FR-PAGE-007: a book's page, from any entry of it the
  // viewer may see, with the readers of the chosen group (or all groups, FR-GROUP-004). Nobody
  // outside the viewer's groups ever shows (FR-GROUP-003); an entry they may not see is "not found".
  const group = z.union([id, z.literal('all')]).default('all');
  // A book named by a search result (FR-PAGE-001): checked like a new book's fields.
  const named = {
    title: text(LIMITS.title),
    author: text(LIMITS.author, { min: 0 }).optional(),
    isbn: z.string().max(17).refine((v) => normalIsbn(v) !== null, 'Not an ISBN.').optional(),
    coverUrl: cover.optional(),
  };
  type Named = { title: string; author?: string; isbn?: string; coverUrl?: string };
  const toNamed = (q: Named): NamedBook => ({ title: q.title, author: q.author || null, isbn: q.isbn === undefined ? null : normalIsbn(q.isbn), coverUrl: q.coverUrl ?? null });
  const showPage = async (request: FastifyRequest, reply: FastifyReply, of: { bookId: string } | NamedBook, chosen: string) => {
    const viewer = me(request);
    if (chosen !== 'all') {
      const membership = await findMembership(ctx.db, chosen, viewer);
      if (membership?.state !== 'active') return reply.code(404).send(notFound);
    }
    const visible = await peopleOf(ctx.db, viewer, null);
    const people = chosen === 'all' ? visible : await peopleOf(ctx.db, viewer, chosen);
    const page = await bookPage(ctx.db, of, viewer, visible, people);
    if (!page) return reply.code(404).send(notFound);
    // FR-COMMENT-003: each reader's entries (a start, and a finish once finished) with the comments the viewer may see.
    const entries = page.readers.flatMap((r) => [
      { bookId: r.bookId, kind: 'started' as const },
      ...(r.status === 'finished' ? [{ bookId: r.bookId, kind: 'finished' as const }] : []),
    ]);
    const counts = await commentCounts(ctx.db, entries, visible);
    // FR-LIST-008: who else wants to read it, in the chosen group.
    const wanted = await wantedBy(ctx.db, page, people.filter((person) => person !== viewer));
    return {
      page: {
        ...page,
        wanted,
        readers: page.readers.map((r) => ({
          ...r,
          comments: { started: counts.get(`${r.bookId}-started`) ?? 0, finished: counts.get(`${r.bookId}-finished`) ?? 0 },
        })),
      },
    };
  };
  scope.get(
    '/:bookId/page',
    { config: { permission: 'signedIn', audit: false }, schema: { params: z.strictObject({ bookId: id }), querystring: z.strictObject({ group }) } },
    async (request, reply) => showPage(request, reply, request.params as { bookId: string }, (request.query as { group: string }).group),
  );
  scope.get(
    '/page',
    { config: { permission: 'signedIn', audit: false }, schema: { querystring: z.strictObject({ ...named, group }) } },
    async (request, reply) => {
      const query = request.query as Named & { group: string };
      return showPage(request, reply, toNamed(query), query.group);
    },
  );

  // FR-PAGE-002: the book's details from the book services, kept for a month (a day when nothing
  // was found). The services see the ISBN or title and author only, never who asks.
  const showDetails = async (request: FastifyRequest, reply: FastifyReply, of: { bookId: string } | NamedBook) => {
    const viewer = me(request);
    const visible = await peopleOf(ctx.db, viewer, null);
    const page = await bookPage(ctx.db, of, viewer, visible, []);
    if (!page) return reply.code(404).send(notFound);
    // FR-BOOK-018: a photo someone in the viewer's groups has of its cover, where it has none.
    const [coverUrl, details] = await Promise.all([page.coverUrl ? null : sharedCover(ctx.db, page, visible), options.search ? detailsOf(ctx.db, page, options.fetch) : {}]);
    return { details, coverUrl };
  };
  const detailsLimit = { permission: 'signedIn' as const, audit: false as const, rateLimit: { max: options.searchesPerMinute, timeWindow: 60_000 } };
  scope.get('/:bookId/details', { config: detailsLimit, schema: { params: z.strictObject({ bookId: id }) } }, async (request, reply) =>
    showDetails(request, reply, request.params as { bookId: string }),
  );
  scope.get('/details', { config: detailsLimit, schema: { querystring: z.strictObject(named) } }, async (request, reply) =>
    showDetails(request, reply, toNamed(request.query as Named)),
  );

  // FR-STATUS-003: what people sharing a group with the user finished, for "What's next?".
  scope.get('/suggestions', { config: { permission: 'signedIn', audit: false } }, async (request) => ({
    suggestions: await suggestions(ctx.db, me(request), await peopleOf(ctx.db, me(request), null)),
  }));

  const bookParams = z.strictObject({ bookId: id });
  const notFound = { error: 'not_found' };

  // FR-BOOK-004, FR-BOOK-006: finished now; stars and review are both optional.
  scope.post(
    '/:bookId/finish',
    {
      config: { permission: 'signedIn', audit: { action: 'books.finish', target: 'bookId' } },
      schema: { params: bookParams, body: z.strictObject({ rating: rating.optional(), review: review.optional() }) },
    },
    async (request, reply) => {
      const { bookId } = request.params as { bookId: string };
      const body = request.body as { rating?: number; review?: string };
      const book = await finishBook(ctx.db, me(request), bookId, { rating: body.rating ?? null, review: body.review ?? null });
      if (book) {
        ctx.services.notifier?.finished(me(request), book);
        return { book };
      }
      // Another reader's book is "not found"; one's own finished book is a conflict.
      return (await ownBook(ctx.db, me(request), bookId)) ? reply.code(409).send({ error: 'already_finished' }) : reply.code(404).send(notFound);
    },
  );

  // FR-BOOK-008: un-finish one's own book.
  scope.post(
    '/:bookId/unfinish',
    { config: { permission: 'signedIn', audit: { action: 'books.unfinish', target: 'bookId' } }, schema: { params: bookParams, body: z.strictObject({}) } },
    async (request, reply) => {
      const { bookId } = request.params as { bookId: string };
      const book = await unfinishBook(ctx.db, me(request), bookId);
      if (book) return { book };
      return (await ownBook(ctx.db, me(request), bookId)) ? reply.code(409).send({ error: 'not_finished' }) : reply.code(404).send(notFound);
    },
  );

  // FR-BOOK-008: edit one's own book. The whole book is sent; author, cover, country, rating
  // and review may be null. Rating and review only for a finished book.
  scope.put(
    '/:bookId',
    {
      config: { permission: 'signedIn', audit: { action: 'books.edit', target: 'bookId' } },
      schema: {
        params: bookParams,
        body: z.strictObject({
          title: text(LIMITS.title),
          author: text(LIMITS.author).nullable(),
          coverUrl: cover.nullable(),
          ring,
          country: z.string().regex(/^[A-Z]{2}$/).nullable(),
          pages: pages.optional(),
          rating: rating.nullable(),
          review: review.nullable(),
        }),
      },
    },
    async (request, reply) => {
      const { bookId } = request.params as { bookId: string };
      const body = request.body as { title: string; author: string | null; coverUrl: string | null; ring: Ring; country: string | null; pages?: number; rating: number | null; review: string | null };
      if (body.country !== null && !isCountryOf(body.ring, body.country)) return reply.code(400).send({ error: 'invalid_input' });
      const current = await ownBook(ctx.db, me(request), bookId);
      if (!current) return reply.code(404).send(notFound);
      // FR-BOOK-016: only a book added before the country was required may stay without one.
      if (body.country === null && current.country !== null) return reply.code(400).send({ error: 'invalid_input' });
      if (current.status !== 'finished' && (body.rating !== null || body.review !== null)) return reply.code(400).send({ error: 'invalid_input' });
      // FR-BOOK-018: the cover it has may stay, also when its photo is gone.
      const coverUrl = body.coverUrl === current.coverUrl ? current.coverUrl : await coverToKeep(ctx.db, me(request), { title: body.title, author: body.author, isbn: current.isbn }, body.coverUrl);
      const book = await editBook(ctx.db, me(request), bookId, { ...body, coverUrl });
      if (coverUrl !== current.coverUrl) await dropCover(ctx.db, current.coverUrl);
      return book ? { book } : reply.code(404).send(notFound);
    },
  );

  // FR-BOOK-018: a photo as the cover of one's own book, from its page; null takes the cover away.
  scope.put(
    '/:bookId/cover',
    {
      config: { permission: 'signedIn', audit: { action: 'books.cover.set', target: 'bookId' } },
      schema: { params: bookParams, body: z.strictObject({ coverUrl: cover.nullable() }) },
    },
    async (request, reply) => {
      const { bookId } = request.params as { bookId: string };
      const book = await ownBook(ctx.db, me(request), bookId);
      if (!book) return reply.code(404).send(notFound);
      const coverUrl = await coverToKeep(ctx.db, me(request), book, (request.body as { coverUrl: string | null }).coverUrl);
      await setCover(ctx.db, me(request), bookId, coverUrl);
      return { coverUrl };
    },
  );

  // FR-MAP-006: move the pin of one's own book, only to a place inside its country.
  scope.put(
    '/:bookId/pin',
    {
      config: { permission: 'signedIn', audit: { action: 'books.pin', target: 'bookId' } },
      schema: { params: bookParams, body: z.strictObject({ lon: z.number().min(-180).max(180), lat: z.number().min(-90).max(90) }) },
    },
    async (request, reply) => {
      const { bookId } = request.params as { bookId: string };
      const { lon, lat } = request.body as { lon: number; lat: number };
      const book = await ownBook(ctx.db, me(request), bookId);
      if (!book) return reply.code(404).send(notFound);
      if (book.country === null || !insideCountry(book.country, lon, lat)) return reply.code(400).send({ error: 'outside_country' });
      await placePin(ctx.db, me(request), bookId, [lon, lat]);
      return { pin: [lon, lat] };
    },
  );

  // FR-MAP-006: the pin back to its automatic place.
  scope.delete(
    '/:bookId/pin',
    { config: { permission: 'signedIn', audit: { action: 'books.unpin', target: 'bookId' } }, schema: { params: bookParams } },
    async (request, reply) => ((await placePin(ctx.db, me(request), (request.params as { bookId: string }).bookId, null)) ? { pin: null } : reply.code(404).send(notFound)),
  );

  // FR-MAP-006: a country's borders, to show where a pin may go. Public map data, the same for everyone.
  scope.get(
    '/borders/:country',
    { config: { permission: 'signedIn', audit: false }, schema: { params: z.strictObject({ country: z.string().regex(/^[A-Z]{2}$/) }) } },
    async (request, reply) => {
      const border = borderOf((request.params as { country: string }).country);
      if (!border) return reply.code(404).send(notFound);
      return reply.header('cache-control', 'private, max-age=86400').send({ type: 'MultiPolygon', coordinates: border });
    },
  );

  // FR-BOOK-008: delete one's own book.
  scope.delete(
    '/:bookId',
    { config: { permission: 'signedIn', audit: { action: 'books.delete', target: 'bookId' } }, schema: { params: bookParams } },
    async (request, reply) => ((await deleteBook(ctx.db, me(request), (request.params as { bookId: string }).bookId)) ? reply.code(204).send() : reply.code(404).send(notFound)),
  );

  const seasonQuery = z.strictObject({ season: z.coerce.number().int().min(FIRST_SEASON).max(9999).optional() });

  // FR-PROF-001, FR-RING-002, FR-SEASON-001: a profile, for the user and people sharing a group
  // with them only (FR-GROUP-003); anyone else gets "not found".
  scope.get(
    '/profile/:userId',
    { config: { permission: 'signedIn', audit: false }, schema: { params: z.strictObject({ userId: id }), querystring: seasonQuery } },
    async (request, reply) => {
      const { userId } = request.params as { userId: string };
      const season = (request.query as { season?: number }).season ?? currentSeason();
      if (!(await sharesGroup(ctx.db, me(request), userId))) return reply.code(404).send(notFound);
      const user = await findUser(ctx.db, userId);
      if (!user) return reply.code(404).send(notFound);
      // FR-LIST-008: what they want to read; one's own list has its own address, with the notes.
      const own = userId === me(request);
      const [books, rings, list] = await Promise.all([profileBooks(ctx.db, userId, season), filledRings(ctx.db, [userId], season), own ? null : sharedList(ctx.db, userId)]);
      return {
        user: { id: user.id, displayName: user.displayName, you: user.id === me(request) },
        season,
        seasons: seasonsUntil(),
        rings: rings.get(userId) ?? [],
        ...books,
        ...(list ? { list } : {}),
      };
    },
  );

  // NFR-UI-003, FR-PROF-004: the filled rings of a group's members this season, as dots in
  // lists, and how many books each finished, for the group's season together.
  scope.get(
    '/groups/:groupId/rings',
    { config: { permission: { group: 'member', param: 'groupId' }, audit: false }, schema: { params: z.strictObject({ groupId: id }) } },
    async (request) => {
      const { groupId } = request.params as { groupId: string };
      const members = (await listMemberships(ctx.db, groupId)).filter((m) => m.state === 'active').map((m) => m.userId);
      const rings = await filledRings(ctx.db, members, currentSeason());
      const finished = await finishedCounts(ctx.db, members, currentSeason());
      // FR-PROF-006: the group's books together, by ring, for the stacks of rings.
      const byRing = await finishedByRing(ctx.db, members, currentSeason());
      return { season: currentSeason(), rings: Object.fromEntries(rings), finished: Object.fromEntries(finished), byRing };
    },
  );

  // FR-BOARD-001, FR-BOARD-003, FR-GROUP-004: the board of one group, or of all the user's
  // groups (each entry once). Only people sharing a group are shown (FR-GROUP-003).
  // FR-MAP-002, FR-GROUP-004: the map's pins for one group or all groups, each book once.
  scope.get(
    '/map',
    {
      config: { permission: 'signedIn', audit: false },
      schema: { querystring: z.strictObject({ group: z.union([id, z.literal('all')]).default('all') }) },
    },
    async (request, reply) => {
      const { group } = request.query as { group: string };
      if (group !== 'all') {
        const membership = await findMembership(ctx.db, group, me(request));
        if (membership?.state !== 'active') return reply.code(404).send(notFound);
      }
      return { pins: await mapBooks(ctx.db, await peopleOf(ctx.db, me(request), group === 'all' ? null : group)) };
    },
  );

  // FR-BOARD-007: Activity was opened; answers when it was opened before, for the "new" divider.
  // Not audited: it happens on every visit and changes nothing but this mark.
  scope.post('/board/seen', { config: { permission: 'signedIn', audit: false }, schema: { body: z.strictObject({}) } }, async (request) => ({ before: await markSeen(ctx.db, me(request)) }));
  // FR-BOARD-007: whether the Activity tab shows its dot.
  scope.get('/board/unseen', { config: { permission: 'signedIn', audit: false } }, async (request) => ({
    unseen: await hasUnseen(ctx.db, me(request), await peopleOf(ctx.db, me(request), null)),
  }));

  const BOARD_PAGE = 20;
  scope.get(
    '/board',
    {
      config: { permission: 'signedIn', audit: false },
      schema: {
        querystring: z.strictObject({
          group: z.union([id, z.literal('all')]).default('all'),
          after: z.string().max(80).optional(),
          // FR-BOARD-010: the Activity filter.
          show: z.enum(BOARD_FILTERS).default('all'),
        }),
      },
    },
    async (request, reply) => {
      const { group, after, show } = request.query as { group: string; after?: string; show: (typeof BOARD_FILTERS)[number] };
      const cursor = after === undefined ? undefined : parseCursor(after);
      if (after !== undefined && !cursor) return reply.code(400).send({ error: 'invalid_input' });
      if (group !== 'all') {
        const membership = await findMembership(ctx.db, group, me(request));
        if (membership?.state !== 'active') return reply.code(404).send(notFound);
      }
      const people = await peopleOf(ctx.db, me(request), group === 'all' ? null : group);
      // FR-BOARD-004: reactions count and name only people sharing a group with the viewer,
      // which in one group's view may be more people than that group.
      const visible = group === 'all' ? people : await peopleOf(ctx.db, me(request), null);
      const page = await boardEvents(ctx.db, people, cursor, BOARD_PAGE, show === 'mentions' ? { show, viewer: me(request), visible } : { show });
      const reactions = await reactionsOf(
        ctx.db,
        page.events.map((e) => ({ bookId: e.book.id, kind: e.kind })),
        me(request),
        visible,
      );
      // FR-COMMENT-007: how many comments the viewer may see, for each entry's comment button.
      const comments = await commentCounts(
        ctx.db,
        page.events.map((e) => ({ bookId: e.book.id, kind: e.kind })),
        visible,
      );
      return { ...page, events: page.events.map((e) => ({ ...e, reactions: reactions.get(e.id) ?? [], comments: comments.get(e.id) ?? 0 })) };
    },
  );

  // FR-BOARD-002, FR-BOARD-005: react to an entry with one emoji, or take one's reaction back.
  // Only entries of people sharing a group with the reacting person; others are "not found".
  const MAX_REACTIONS = 20;
  const reactionParams = z.strictObject({ bookId: id, kind: z.enum(ENTRY_KINDS) });
  const emoji = z.string().max(MAX_EMOJI_LENGTH).refine(isEmoji, 'Not a single emoji.');
  /** The entry, if the viewer may react to it. */
  const reactable = async (viewer: string, bookId: string, kind: EntryKind) => {
    const entry = await entryOf(ctx.db, bookId, kind);
    return entry && (await sharesGroup(ctx.db, viewer, entry.owner)) ? entry : undefined;
  };
  const entryReactions = async (viewer: string, bookId: string, kind: EntryKind) =>
    (await reactionsOf(ctx.db, [{ bookId, kind }], viewer, await peopleOf(ctx.db, viewer, null))).get(`${bookId}-${kind}`) ?? [];
  scope.put(
    '/:bookId/reactions/:kind',
    {
      config: { permission: 'signedIn', audit: { action: 'books.react', target: 'bookId' } },
      schema: { params: reactionParams, body: z.strictObject({ emoji }) },
    },
    async (request, reply) => {
      const { bookId, kind } = request.params as { bookId: string; kind: EntryKind };
      const { emoji: chosen } = request.body as { emoji: string };
      const entry = await reactable(me(request), bookId, kind);
      if (!entry) return reply.code(404).send(notFound);
      if ((await addReaction(ctx.db, { bookId, kind, userId: me(request), emoji: chosen }, MAX_REACTIONS)) === 'full') {
        return reply.code(409).send({ error: 'too_many_reactions' });
      }
      // The entry's owner hears of it (FR-NOTIF-001), unless it is their own reaction.
      ctx.services.notifier?.reacted(me(request), entry.owner, { bookId, kind, title: entry.title }, chosen);
      return { reactions: await entryReactions(me(request), bookId, kind) };
    },
  );
  scope.delete(
    '/:bookId/reactions/:kind',
    {
      config: { permission: 'signedIn', audit: { action: 'books.unreact', target: 'bookId' } },
      schema: { params: reactionParams, querystring: z.strictObject({ emoji }) },
    },
    async (request, reply) => {
      const { bookId, kind } = request.params as { bookId: string; kind: EntryKind };
      const { emoji: chosen } = request.query as { emoji: string };
      if (!(await reactable(me(request), bookId, kind))) return reply.code(404).send(notFound);
      await removeReaction(ctx.db, { bookId, kind, userId: me(request), emoji: chosen });
      return { reactions: await entryReactions(me(request), bookId, kind) };
    },
  );

  // FR-COMMENT-001 to FR-COMMENT-007: comments on entries. Only people sharing a group with the
  // entry's owner comment and read; each viewer sees only comments by people sharing a group
  // with them (FR-GROUP-003). Anything else is "not found".
  const commentBody = text(LIMITS.comment, { multiline: true });
  const commentParams = z.strictObject({ commentId: id });
  // FR-BOARD-008: milestones take reactions, not comments (owner's decision).
  const entryParams = z.strictObject({ bookId: id, kind: z.enum(['started', 'finished']) });
  const thread = async (viewer: string, entry: { bookId: string; kind: EntryKind; owner: string }) =>
    threadOf(ctx.db, entry, viewer, await peopleOf(ctx.db, viewer, null));
  scope.get('/:bookId/comments/:kind', { config: { permission: 'signedIn', audit: false }, schema: { params: entryParams } }, async (request, reply) => {
    const { bookId, kind } = request.params as { bookId: string; kind: EntryKind };
    const entry = await reactable(me(request), bookId, kind);
    if (!entry) return reply.code(404).send(notFound);
    return { comments: await thread(me(request), { bookId, kind, owner: entry.owner }) };
  });
  // FR-COMMENT-008: whom the viewer may mention on this entry, offered after "@".
  scope.get('/:bookId/comments/:kind/people', { config: { permission: 'signedIn', audit: false }, schema: { params: entryParams } }, async (request, reply) => {
    const { bookId, kind } = request.params as { bookId: string; kind: EntryKind };
    const entry = await reactable(me(request), bookId, kind);
    if (!entry) return reply.code(404).send(notFound);
    return { people: await mentionable(ctx.db, entry.owner, me(request)) };
  });
  scope.post(
    '/:bookId/comments/:kind',
    {
      config: { permission: 'signedIn', audit: { action: 'books.comment', target: 'bookId' } },
      schema: { params: entryParams, body: z.strictObject({ body: commentBody, answers: id.optional() }) },
    },
    async (request, reply) => {
      const { bookId, kind } = request.params as { bookId: string; kind: EntryKind };
      const { body, answers } = request.body as { body: string; answers?: string };
      const entry = await reactable(me(request), bookId, kind);
      if (!entry) return reply.code(404).send(notFound);
      // A reply answers a comment the writer can see.
      let answeredAuthor: string | null = null;
      if (answers !== undefined) {
        const answered = await commentOf(ctx.db, answers);
        if (!answered || answered.bookId !== bookId || answered.kind !== kind || !(await sharesGroup(ctx.db, me(request), answered.author))) {
          return reply.code(404).send(notFound);
        }
        // A deleted comment's author is not told of replies to it.
        if (!answered.deleted) answeredAuthor = answered.author;
      }
      const made = await addComment(ctx.db, { bookId, kind, userId: me(request), body, parentId: answers ?? null });
      if (made === 'no_parent') return reply.code(404).send(notFound);
      // FR-COMMENT-008: only people who may see the entry and the comment are mentioned.
      const mentioned = await saveMentions(ctx.db, made, body, (await mentionable(ctx.db, entry.owner, me(request))).map((p) => p.id));
      // FR-COMMENT-005, FR-COMMENT-008: the mentioned, the answered and the entry's owner hear of it.
      ctx.services.notifier?.commented(
        me(request),
        { bookId, kind, title: entry.title, owner: entry.owner },
        { id: made, body, answers: answeredAuthor, mentioned },
      );
      return reply.code(201).send({ id: made, comments: await thread(me(request), { bookId, kind, owner: entry.owner }) });
    },
  );
  /** The comment's entry, if the viewer may see both the entry and the comment. */
  const visibleComment = async (viewer: string, commentId: string) => {
    const comment = await commentOf(ctx.db, commentId);
    if (!comment || !(await sharesGroup(ctx.db, viewer, comment.owner)) || !(await sharesGroup(ctx.db, viewer, comment.author))) return undefined;
    return comment;
  };
  scope.put(
    '/comments/:commentId',
    {
      config: { permission: 'signedIn', audit: { action: 'books.comment.edit', target: 'commentId' } },
      schema: { params: commentParams, body: z.strictObject({ body: commentBody }) },
    },
    async (request, reply) => {
      const { commentId } = request.params as { commentId: string };
      const { body } = request.body as { body: string };
      const comment = await visibleComment(me(request), commentId);
      if (!comment) return reply.code(404).send(notFound);
      if (!(await editComment(ctx.db, commentId, me(request), body))) return reply.code(403).send({ error: 'forbidden' });
      const added = await saveMentions(ctx.db, commentId, body, (await mentionable(ctx.db, comment.owner, me(request))).map((p) => p.id));
      // FR-COMMENT-008: those mentioned by the edit are told; nobody else hears of an edit.
      const edited = added.length > 0 ? await entryOf(ctx.db, comment.bookId, comment.kind) : undefined;
      if (edited) {
        ctx.services.notifier?.commented(
          me(request),
          { bookId: comment.bookId, kind: comment.kind, title: edited.title, owner: comment.owner },
          { id: commentId, body, answers: null, mentioned: added, edit: true },
        );
      }
      return { comments: await thread(me(request), { bookId: comment.bookId, kind: comment.kind, owner: comment.owner }) };
    },
  );
  scope.delete(
    '/comments/:commentId',
    { config: { permission: 'signedIn', audit: { action: 'books.comment.delete', target: 'commentId' } }, schema: { params: commentParams } },
    async (request, reply) => {
      const { commentId } = request.params as { commentId: string };
      const viewer = me(request);
      const comment = await visibleComment(viewer, commentId);
      if (!comment || comment.deleted) return reply.code(404).send(notFound);
      // FR-COMMENT-004: the author, or an admin of a group with both the entry's owner and the author.
      if (comment.author !== viewer && !(await adminOver(ctx.db, viewer, comment.owner, comment.author))) return reply.code(403).send({ error: 'forbidden' });
      await deleteComment(ctx.db, commentId);
      return { comments: await thread(viewer, { bookId: comment.bookId, kind: comment.kind, owner: comment.owner }) };
    },
  );
  // FR-COMMENT-006: reactions on comments, as on entries.
  const commentReactionsOf = async (viewer: string, commentId: string, entry: { bookId: string; kind: EntryKind; owner: string }) =>
    (await thread(viewer, entry)).find((c) => c.id === commentId)?.reactions ?? [];
  scope.put(
    '/comments/:commentId/reactions',
    {
      config: { permission: 'signedIn', audit: { action: 'books.comment.react', target: 'commentId' } },
      schema: { params: commentParams, body: z.strictObject({ emoji }) },
    },
    async (request, reply) => {
      const { commentId } = request.params as { commentId: string };
      const { emoji: chosen } = request.body as { emoji: string };
      const comment = await visibleComment(me(request), commentId);
      if (!comment || comment.deleted) return reply.code(404).send(notFound);
      if ((await addCommentReaction(ctx.db, commentId, me(request), chosen, MAX_REACTIONS)) === 'full') return reply.code(409).send({ error: 'too_many_reactions' });
      return { reactions: await commentReactionsOf(me(request), commentId, comment) };
    },
  );
  scope.delete(
    '/comments/:commentId/reactions',
    {
      config: { permission: 'signedIn', audit: { action: 'books.comment.unreact', target: 'commentId' } },
      schema: { params: commentParams, querystring: z.strictObject({ emoji }) },
    },
    async (request, reply) => {
      const { commentId } = request.params as { commentId: string };
      const { emoji: chosen } = request.query as { emoji: string };
      const comment = await visibleComment(me(request), commentId);
      if (!comment) return reply.code(404).send(notFound);
      await removeCommentReaction(ctx.db, commentId, me(request), chosen);
      return { reactions: await commentReactionsOf(me(request), commentId, comment) };
    },
  );
}
