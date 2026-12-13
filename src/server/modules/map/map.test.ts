import { gunzipSync, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import type { OutboundRequest, OutboundResponse } from '../../core/net/outbound.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { parseTilePath, TileCache, upstreamUrl } from './tiles.ts';

/** NFR-SEC-019: the tests never reach the internet; each records what would have been asked. */
const asked: { url: string; options: OutboundRequest }[] = [];
let answer: (url: string) => OutboundResponse | Promise<OutboundResponse> = () => {
  throw new Error('offline');
};
vi.mock('../../core/net/outbound.ts', async (original) => ({
  ...(await original<typeof import('../../core/net/outbound.ts')>()),
  fetchAllowed: async (url: string, options: OutboundRequest) => {
    asked.push({ url, options });
    return answer(url);
  },
}));

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  books: { enabled: true, search: false }\n  map: { enabled: true, cacheMegabytes: 1 }', registry),
    registry,
    version: '1.0.0-abcdef0',
    audit: { record: async () => undefined },
    logger: createLogger(() => undefined),
  });
});
afterAll(async () => {
  await app.close();
  await database.drop();
});
beforeEach(() => {
  asked.length = 0;
});

const TILE = 'planet/20261122_124456_pt/3/4/2.pbf';
const person = async () => (await createUser(database.pool, { displayName: 'Reader' })).id;
const get = (path: string, user: string | null, encoding = 'gzip, deflate, br') =>
  app.inject({ method: 'GET', url: `/api/map/tiles/${path}`, headers: { ...sameOrigin, 'accept-encoding': encoding, ...(user ? { 'x-test-user': user } : {}) } });

describe('FR-MAP-001, NFR-SEC-019: map data comes through the app, only what the map needs', () => {
  it('reads only tile, font and tile-list paths, within the world and the app\'s fonts', () => {
    expect(parseTilePath('planet')).toEqual({ kind: 'tilejson' });
    expect(parseTilePath(TILE)).toEqual({ kind: 'tile', version: '20261122_124456_pt', z: 3, x: 4, y: 2 });
    expect(parseTilePath('fonts/Noto Sans Regular/0-255.pbf')).toEqual({ kind: 'font', stack: 'Noto Sans Regular', range: '0-255' });
    for (const bad of [
      'planet/20261122_124456_pt/3/8/2.pbf',
      'planet/20261122_124456_pt/13/0/0.pbf',
      'planet/../../etc/passwd',
      'fonts/Comic Sans/0-255.pbf',
      'fonts/Noto Sans Regular/1-256.pbf',
      'sprites/ofm',
      'styles/positron',
      'https://evil.example/x',
    ]) {
      expect(parseTilePath(bad), bad).toBeUndefined();
    }
    expect(upstreamUrl({ kind: 'font', stack: 'Noto Sans Bold', range: '256-511' })).toBe('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/256-511.pbf');
  });

  it('passes a tile on, still compressed, and asks the map service only once', async () => {
    const me = await person();
    const tile = Buffer.from('vector tile bytes');
    answer = () => ({ contentType: 'application/vnd.mapbox-vector-tile', encoding: 'gzip', body: gzipSync(tile) });
    const first = await get(TILE, me);
    expect(first.statusCode).toBe(200);
    expect(first.headers['content-encoding']).toBe('gzip');
    expect(first.headers['content-type']).toBe('application/vnd.mapbox-vector-tile');
    expect(first.headers['cache-control']).toBe('private, max-age=2592000');
    expect(first.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(gunzipSync(first.rawPayload).toString()).toBe('vector tile bytes');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ url: `https://tiles.openfreemap.org/${TILE}`, options: { allowHosts: ['tiles.openfreemap.org'], accept: 'tile', gzip: true } });
    // From memory now; a browser without gzip gets it unpacked.
    const second = await get(TILE, me, 'identity');
    expect(second.headers['content-encoding']).toBeUndefined();
    expect(second.rawPayload.toString()).toBe('vector tile bytes');
    expect(asked).toHaveLength(1);
  });

  it('asks once for many readers at the same moment', async () => {
    const me = await person();
    let release: () => void = () => undefined;
    answer = () =>
      new Promise((resolve) => {
        release = () => resolve({ contentType: 'application/x-protobuf', body: Buffer.from('font') });
      });
    const path = 'fonts/Noto Sans Bold/0-255.pbf';
    const both = Promise.all([get(encodeURI(path), me), get(encodeURI(path), me)]);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    release();
    expect((await both).map((r) => r.statusCode)).toEqual([200, 200]);
    expect(asked).toHaveLength(1);
  });

  it('refuses other paths, signed-out readers and map service failures', async () => {
    const me = await person();
    answer = () => {
      throw new Error('down');
    };
    expect((await get('styles/positron', me)).statusCode).toBe(404);
    expect((await get(TILE, null)).statusCode).toBe(401);
    expect((await get('planet/20261122_124456_pt/2/1/1.pbf', me)).statusCode).toBe(502);
    expect(asked.map((a) => a.url)).toEqual(['https://tiles.openfreemap.org/planet/20261122_124456_pt/2/1/1.pbf']);
  });

  it('keeps tiles in memory up to a size, dropping the least recently used', () => {
    const cache = new TileCache(10);
    const entry = (n: number) => ({ contentType: 'x', body: Buffer.alloc(n) });
    cache.set('a', entry(4));
    cache.set('b', entry(4));
    cache.get('a');
    cache.set('c', entry(4));
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBeDefined();
    expect(cache.bytes).toBe(8);
    cache.set('huge', entry(11));
    expect(cache.get('huge')).toBeUndefined();
  });
});
