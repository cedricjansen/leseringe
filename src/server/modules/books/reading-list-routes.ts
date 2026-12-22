import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { id, LIMITS, text } from '../../core/security/text.ts';
import { peopleOf, sharesGroup } from '../groups/index.ts';
import { cover, coverToKeep } from './cover-routes.ts';
import { filledRings } from './db/books.ts';
import { addToList, ownList, removeFromList, setNote, tickOff } from './db/reading-list.ts';
import { MAX_PAGES } from './pages.ts';
import { isCountryOf, RINGS, type Ring } from './regions.ts';
import { currentSeason } from './seasons.ts';
import { normalIsbn } from './sources.ts';

const note = text(LIMITS.review, { min: 0 });

/** FR-LIST-001 to FR-LIST-008: the reading list, under /api/books/list. Only its owner reads or changes it here. */
export function readingListRoutes(scope: FastifyInstance, ctx: ModuleContext): void {
  const me = (request: FastifyRequest) => (request as { actorId?: string | null }).actorId ?? '';
  const notFound = { error: 'not_found' };
  const params = z.strictObject({ entryId: id });
  const entryOf = (request: FastifyRequest) => (request.params as { entryId: string }).entryId;

  // FR-LIST-006: with the rings already filled this season, to name the books that would fill one.
  scope.get('/list', { config: { permission: 'signedIn', audit: false } }, async (request) => {
    const user = me(request);
    const [entries, rings] = await Promise.all([ownList(ctx.db, user, await peopleOf(ctx.db, user, null)), filledRings(ctx.db, [user], currentSeason())]);
    return { entries, rings: rings.get(user) ?? [] };
  });

  // FR-LIST-002, FR-LIST-003: only the title is needed.
  scope.post(
    '/list',
    {
      config: { permission: 'signedIn', audit: { action: 'books.list.add' } },
      schema: {
        body: z.strictObject({
          title: text(LIMITS.title),
          author: text(LIMITS.author, { min: 0 }).optional(),
          coverUrl: cover.nullable().optional(),
          isbn: z.string().max(17).refine((v) => normalIsbn(v) !== null, 'Not an ISBN.').optional(),
          ring: z.enum(RINGS).optional(),
          country: z.string().regex(/^[A-Z]{2}$/).optional(),
          pages: z.number().int().min(1).max(MAX_PAGES).optional(),
          note: note.optional(),
          from: id.optional(),
        }),
      },
    },
    async (request, reply) => {
      const body = request.body as { title: string; author?: string; coverUrl?: string | null; isbn?: string; ring?: Ring; country?: string; pages?: number; note?: string; from?: string };
      if (body.country !== undefined && (body.ring === undefined || !isCountryOf(body.ring, body.country))) return reply.code(400).send({ error: 'invalid_input' });
      const user = me(request);
      // FR-GROUP-003: only someone sharing a group is remembered, and never oneself.
      const from = body.from !== undefined && body.from !== user && (await sharesGroup(ctx.db, user, body.from)) ? body.from : null;
      const named = { title: body.title, author: body.author || null, isbn: body.isbn === undefined ? null : normalIsbn(body.isbn) };
      const result = await addToList(ctx.db, user, {
        ...named,
        coverUrl: await coverToKeep(ctx.db, user, named, body.coverUrl),
        ring: body.ring ?? null,
        country: body.country ?? null,
        pages: body.pages ?? null,
        note: body.note || null,
        fromUser: from,
      });
      if (result === 'full') return reply.code(409).send({ error: 'list_full' });
      return reply.code(result.added ? 201 : 200).send({ id: result.id });
    },
  );

  scope.put(
    '/list/:entryId',
    { config: { permission: 'signedIn', audit: { action: 'books.list.note', target: 'entryId' } }, schema: { params, body: z.strictObject({ note }) } },
    async (request, reply) =>
      (await setNote(ctx.db, me(request), entryOf(request), (request.body as { note: string }).note || null)) ? reply.code(204).send() : reply.code(404).send(notFound),
  );

  // FR-LIST-005: ticked off, and undone.
  scope.put(
    '/list/:entryId/read',
    { config: { permission: 'signedIn', audit: { action: 'books.list.read', target: 'entryId' } }, schema: { params, body: z.strictObject({ read: z.boolean() }) } },
    async (request, reply) =>
      (await tickOff(ctx.db, me(request), entryOf(request), (request.body as { read: boolean }).read)) ? reply.code(204).send() : reply.code(404).send(notFound),
  );

  scope.delete(
    '/list/:entryId',
    { config: { permission: 'signedIn', audit: { action: 'books.list.remove', target: 'entryId' } }, schema: { params } },
    async (request, reply) => ((await removeFromList(ctx.db, me(request), entryOf(request))) ? reply.code(204).send() : reply.code(404).send(notFound)),
  );
}
