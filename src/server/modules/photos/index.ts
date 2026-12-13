import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { BINARY_BODY } from '../../core/security/schemas.ts';
import { id } from '../../core/security/text.ts';
import { peopleOf, sharesGroup } from '../groups/index.ts';
import { photoOf, photoVersions, removePhoto, savePhoto } from './db/photos.ts';
import { makePhoto, NotAPhotoError } from './image.ts';

const notFound = { error: 'not_found' };
/** Types a browser may send; what the file really is, the server checks itself. */
const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Profile photos (T17, FR-PROF-002, NFR-SEC-010), under /api/photos. A photo is seen only by
 * its owner and the people sharing a group with them (FR-GROUP-003); without one, the app
 * shows the person's initial.
 */
export const photosModule = defineModule({
  name: 'photos',
  dependsOn: ['groups'],
  settings: z.strictObject({
    /** The largest upload accepted; the app shrinks photos on the phone before sending them. */
    maxUploadMegabytes: z.number().min(0.1).max(20).default(8),
    /** Photo uploads per address and hour. */
    uploadsPerHour: z.number().int().min(1).max(1000).default(20),
  }),
  routes(scope, ctx) {
    const me = (request: { actorId?: string | null }) => request.actorId ?? '';
    scope.addContentTypeParser(UPLOAD_TYPES, { parseAs: 'buffer', bodyLimit: Math.round(ctx.settings.maxUploadMegabytes * 1_000_000) }, (_request, body, done) => {
      done(null, body);
    });

    // A new photo of oneself.
    scope.put(
      '/me',
      {
        config: { permission: 'signedIn', audit: { action: 'photos.set' }, rateLimit: { max: ctx.settings.uploadsPerHour, timeWindow: 3_600_000 } },
        // The image's bytes; what they are, makePhoto finds out.
        schema: { body: BINARY_BODY },
      },
      async (request, reply) => {
        let image: Buffer;
        try {
          image = await makePhoto(request.body as Buffer);
        } catch (error) {
          if (error instanceof NotAPhotoError) return reply.code(400).send({ error: 'not_a_photo' });
          throw error;
        }
        return { version: await savePhoto(ctx.db, me(request), image) };
      },
    );

    scope.delete('/me', { config: { permission: 'signedIn', audit: { action: 'photos.remove' } } }, async (request) => {
      await removePhoto(ctx.db, me(request));
      return { version: null };
    });

    // Whose photos the user may see, and their versions: oneself and the people in their groups.
    scope.get('/', { config: { permission: 'signedIn', audit: false } }, async (request) => {
      return { photos: await photoVersions(ctx.db, await peopleOf(ctx.db, me(request), null)) };
    });

    // A person's photo. The address carries its version, so it may be kept for good.
    scope.get(
      '/:userId',
      { config: { permission: 'signedIn', audit: false }, schema: { params: z.strictObject({ userId: id }), querystring: z.strictObject({ v: z.string().max(20).optional() }) } },
      async (request, reply) => {
        const { userId } = request.params as { userId: string };
        if (userId !== me(request) && !(await sharesGroup(ctx.db, me(request), userId))) return reply.code(404).send(notFound);
        const photo = await photoOf(ctx.db, userId);
        if (!photo) return reply.code(404).send(notFound);
        const current = (request.query as { v?: string }).v === photo.version;
        return reply
          .header('content-type', 'image/jpeg')
          .header('cache-control', current ? 'private, max-age=31536000, immutable' : 'private, no-cache')
          .header('content-security-policy', "default-src 'none'; sandbox")
          .send(photo.image);
      },
    );
  },
});
