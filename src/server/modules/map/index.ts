import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { fetchAllowed, type OutboundResponse } from '../../core/net/outbound.ts';
import { cacheSeconds, parseTilePath, requestFor, TileCache, upstreamUrl } from './tiles.ts';

/**
 * The world map (T16, FR-MAP-001 to FR-MAP-004): the map's data through the app, under
 * /api/map/tiles/<path at OpenFreeMap>. The pins come from the books module.
 */
export const mapModule = defineModule({
  name: 'map',
  dependsOn: ['books'],
  settings: z.strictObject({
    /** Ask OpenFreeMap for tiles. Off (tests), the map shows only the built-in world outline. */
    tiles: z.boolean().default(true),
    /** Tiles and fonts kept in memory, shared by everyone. */
    cacheMegabytes: z.number().int().min(1).max(512).default(64),
    /** Requests per address and minute: a map view asks for a few dozen. */
    requestsPerMinute: z.number().int().min(10).max(100_000).default(1200),
  }),
  routes(scope, ctx) {
    const cache = new TileCache(ctx.settings.cacheMegabytes * 1_000_000);
    const asking = new Map<string, Promise<OutboundResponse>>();

    scope.get(
      '/tiles/*',
      {
        // Map data is the same for everyone and holds nothing about anyone: no audit event.
        config: { permission: 'signedIn', audit: false, rateLimit: { max: ctx.settings.requestsPerMinute, timeWindow: 60_000 } },
        schema: { params: z.strictObject({ '*': z.string().max(120) }) },
      },
      async (request, reply) => {
        const path = parseTilePath((request.params as { '*': string })['*']);
        if (!path || !ctx.settings.tiles) return reply.code(404).send({ error: 'not_found' });
        const url = upstreamUrl(path);
        let answer = cache.get(url);
        if (!answer) {
          let pending = asking.get(url);
          if (!pending) {
            pending = fetchAllowed(url, requestFor(path));
            asking.set(url, pending);
          }
          try {
            answer = await pending;
            cache.set(url, answer);
          } catch {
            return reply.code(502).send({ error: 'map_unavailable' });
          } finally {
            asking.delete(url);
          }
        }
        let body = answer.body;
        if (answer.encoding === 'gzip') {
          if (/\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''))) reply.header('content-encoding', 'gzip');
          else body = gunzipSync(body);
        }
        return reply
          .header('content-type', answer.contentType)
          .header('vary', 'accept-encoding')
          .header('cache-control', `private, max-age=${String(cacheSeconds(path))}`)
          .header('content-security-policy', "default-src 'none'; sandbox")
          .send(body);
      },
    );
  },
});
