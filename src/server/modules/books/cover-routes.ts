import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Queryable } from '../../core/db/pool.ts';
import { NotAPhotoError, reencode, UPLOAD_TYPES } from '../../core/image.ts';
import type { ModuleContext } from '../../core/module.ts';
import { BINARY_BODY } from '../../core/security/schemas.ts';
import { id } from '../../core/security/text.ts';
import { peopleOf } from '../groups/index.ts';
import { coverImage, coverPhotoId, saveCover, sharedCover } from './db/covers.ts';
import type { NamedBook } from './db/pages.ts';
import { isAllowedCover } from './sources.ts';

export interface CoverRouteOptions {
  readonly maxUploadMegabytes: number;
  readonly coverPhotosPerHour: number;
}

/** A cover's size in pixels, 2:3: sharp at the largest size the app shows (the book's page, 3x). */
export const COVER_WIDTH = 480;
export const COVER_HEIGHT = 720;

/** A cover as a request names it: from an allowed service (NFR-SEC-011) or a photo (FR-BOOK-018). */
export const cover = z.string().max(300).refine((v) => isAllowedCover(v) || coverPhotoId(v) !== null, 'Not an allowed cover.');

/**
 * FR-BOOK-018: the cover a book is added with. A photo only if the reader may see it. Left out, a
 * photo of the same book from the reader's groups; null means none is wanted.
 */
export async function coverToKeep(db: Queryable, userId: string, book: Omit<NamedBook, 'coverUrl'>, given: string | null | undefined): Promise<string | null> {
  if (given === null) return null;
  const photo = given === undefined ? null : coverPhotoId(given);
  if (given !== undefined && !photo) return given;
  const people = await peopleOf(db, userId, null);
  if (given === undefined || !photo) return sharedCover(db, book, people);
  return (await coverImage(db, photo, userId, people)) ? given : null;
}

/** FR-BOOK-018, NFR-SEC-010: photographed covers, under /api/books/covers. */
export function coverRoutes(scope: FastifyInstance, ctx: ModuleContext, options: CoverRouteOptions): void {
  const me = (request: { actorId?: string | null }) => request.actorId ?? '';
  scope.addContentTypeParser(UPLOAD_TYPES, { parseAs: 'buffer', bodyLimit: Math.round(options.maxUploadMegabytes * 1_000_000) }, (_request, body, done) => {
    done(null, body);
  });

  scope.post(
    '/covers',
    {
      config: { permission: 'signedIn', audit: { action: 'books.cover.add' }, rateLimit: { max: options.coverPhotosPerHour, timeWindow: 3_600_000 } },
      // The image's bytes; what they are, reencode finds out.
      schema: { body: BINARY_BODY },
    },
    async (request, reply) => {
      let image: Buffer;
      try {
        image = await reencode(request.body as Buffer, { width: COVER_WIDTH, height: COVER_HEIGHT, position: 'centre' });
      } catch (error) {
        if (error instanceof NotAPhotoError) return reply.code(400).send({ error: 'not_a_photo' });
        throw error;
      }
      return reply.code(201).send({ coverUrl: await saveCover(ctx.db, me(request), image) });
    },
  );

  // A photo never changes under its address, so the browser may keep it.
  scope.get('/covers/:photoId', { config: { permission: 'signedIn', audit: false }, schema: { params: z.strictObject({ photoId: id }) } }, async (request, reply) => {
    const image = await coverImage(ctx.db, (request.params as { photoId: string }).photoId, me(request), await peopleOf(ctx.db, me(request), null));
    if (!image) return reply.code(404).send({ error: 'not_found' });
    return reply
      .header('content-type', 'image/jpeg')
      .header('cache-control', 'private, max-age=604800, immutable')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .send(image);
  });
}
