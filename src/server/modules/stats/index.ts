import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { id } from '../../core/security/text.ts';
import { currentSeason, seasonBooks } from '../books/index.ts';
import { listMemberships } from '../groups/index.ts';

/**
 * Group widgets (T53, FR-STATS-001): the group's season in pages, kilometres and places. The
 * server gives the books; the app works out the numbers. Routes under /api/stats.
 */
export const statsModule = defineModule({
  name: 'stats',
  dependsOn: ['books', 'groups'],
  routes(scope, ctx) {
    // FR-GROUP-012: for members only. No review or rating: the widgets need none.
    scope.get(
      '/groups/:groupId',
      { config: { permission: { group: 'member', param: 'groupId' }, audit: false }, schema: { params: z.strictObject({ groupId: id }) } },
      async (request) => {
        const { groupId } = request.params as { groupId: string };
        const members = (await listMemberships(ctx.db, groupId)).filter((m) => m.state === 'active').map((m) => m.userId);
        const season = currentSeason();
        const books = (await seasonBooks(ctx.db, members, season)).map(({ user, book, pin }) => ({
          user,
          pin,
          book: {
            id: book.id,
            title: book.title,
            author: book.author,
            coverUrl: book.coverUrl,
            ring: book.ring,
            country: book.country,
            pages: book.pages,
            finishedAt: book.finishedAt,
          },
        }));
        return { season, reading: books.filter((b) => b.book.finishedAt === null), finished: books.filter((b) => b.book.finishedAt !== null) };
      },
    );
  },
});
