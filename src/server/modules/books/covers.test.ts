import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';
import { COVER_HEIGHT, COVER_WIDTH } from './cover-routes.ts';
import { dropUnusedCovers } from './db/covers.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  books: { enabled: true, search: false, maxUploadMegabytes: 0.5 }', registry),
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

const person = async (name: string) => (await createUser(database.pool, { displayName: name })).id;
async function group(admin: string, ...members: string[]) {
  const { group: made } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: admin });
  for (const member of members) await addMembership(database.pool, { groupId: made.id, userId: member, joinedVia: 'link' });
}
const as = (user: string) => ({ ...sameOrigin, 'x-test-user': user });
const picture = () =>
  sharp({ create: { width: 600, height: 900, channels: 3, background: '#3366cc' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'PhoneMaker' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 31/1 0/1' } })
    .toBuffer();
const upload = (user: string, payload: Buffer, type = 'image/jpeg') => app.inject({ method: 'POST', url: '/api/books/covers', headers: { ...as(user), 'content-type': type }, payload });
const photoOf = async (user: string) => (await upload(user, await picture())).json<{ coverUrl: string }>().coverUrl;
const send = (user: string, method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url: `/api/books${url}`, headers: as(user), ...(payload ? { payload } : {}) });
interface Made {
  id: string;
  coverUrl: string | null;
}
const start = async (user: string, body: object) => (await send(user, 'POST', '', { ring: 'asia', country: 'JP', pages: 200, ...body })).json<{ book: Made }>().book;
const image = (user: string, cover: string) => app.inject({ method: 'GET', url: `/api/books/covers/${cover.slice(6)}`, headers: as(user) });
const status = async (user: string, cover: string) => (await image(user, cover)).statusCode;
const whole = { title: 'Kitchen', author: 'Banana Yoshimoto', ring: 'asia', country: 'JP', rating: null, review: null };

describe('FR-BOOK-018: photographed covers', () => {
  it('NFR-SEC-010: re-encodes to a cover\'s shape, without location; refuses what is no photo or too large', async () => {
    const ada = await person('Ada');
    const made = await upload(ada, await picture());
    expect(made.statusCode).toBe(201);
    const { coverUrl } = made.json<{ coverUrl: string }>();
    const stored = (await image(ada, coverUrl)).rawPayload;
    const meta = await sharp(stored).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(['jpeg', COVER_WIDTH, COVER_HEIGHT, undefined]);
    expect(stored.includes('PhoneMaker')).toBe(false);
    expect((await upload(ada, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).statusCode).toBe(400);
    expect((await upload(ada, Buffer.alloc(600_000))).statusCode).toBe(413);
    expect((await upload(ada, await picture(), 'image/svg+xml')).statusCode).toBe(415);
    expect((await app.inject({ method: 'POST', url: '/api/books/covers', headers: { ...sameOrigin, 'content-type': 'image/jpeg' }, payload: await picture() })).statusCode).toBe(401);
  });

  it('FR-GROUP-003: is seen only by people who may see a book or list entry with it', async () => {
    const [ada, ben, stranger] = [await person('Ada'), await person('Ben'), await person('Stranger')];
    await group(ada, ben);
    const cover = await photoOf(ada);
    // Not used yet: only for the person who took it.
    expect([await status(ada, cover), await status(ben, cover)]).toEqual([200, 404]);
    expect((await start(ada, { title: 'Kitchen', coverUrl: cover })).coverUrl).toBe(cover);
    expect([await status(ada, cover), await status(ben, cover), await status(stranger, cover)]).toEqual([200, 200, 404]);
    const listed = await photoOf(ada);
    const entry = (await send(ada, 'POST', '/list', { title: 'Momo', coverUrl: listed })).json<{ id: string }>().id;
    expect([await status(ben, listed), await status(stranger, listed)]).toEqual([200, 404]);
    // Ticked off, the entry shows to nobody else any more (FR-LIST-005).
    await send(ada, 'PUT', `/list/${entry}/read`, { read: true });
    expect([await status(ada, listed), await status(ben, listed)]).toEqual([200, 404]);
    // Someone else's photo cannot be taken by its address.
    expect((await start(stranger, { title: 'Other', coverUrl: cover })).coverUrl).toBeNull();
    expect([await status(stranger, cover)]).toEqual([404]);
  });

  it('FR-PAGE-007: serves the same book in one\'s groups too, unless none is wanted', async () => {
    const [ada, ben, cleo, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Stranger')];
    await group(ada, ben, cleo);
    const cover = await photoOf(ada);
    await start(ada, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: cover });
    const details = await app.inject({ method: 'GET', url: '/api/books/details?title=kitchen&author=banana%20yoshimoto', headers: as(ben) });
    expect(details.json()).toEqual({ details: {}, coverUrl: cover });
    expect((await start(ben, { title: 'kitchen!', author: 'banana yoshimoto' })).coverUrl).toBe(cover);
    expect((await start(cleo, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: null })).coverUrl).toBeNull();
    expect((await start(stranger, { title: 'Kitchen', author: 'Banana Yoshimoto' })).coverUrl).toBeNull();
    expect((await start(ben, { title: 'Another' })).coverUrl).toBeNull();
  });

  it('FR-BOOK-008: is changed from the page and when editing, one\'s own book only, and shows first there', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const found = 'https://covers.openlibrary.org/b/id/123-M.jpg';
    const hers = await start(ada, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: found });
    const his = await start(ben, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: found });
    const cover = await photoOf(ada);
    expect((await send(ben, 'PUT', `/${hers.id}/cover`, { coverUrl: null })).statusCode).toBe(404);
    expect((await send(ada, 'PUT', `/${hers.id}/cover`, { coverUrl: 'https://example.org/a.jpg' })).statusCode).toBe(400);
    expect((await send(ada, 'PUT', `/${hers.id}/cover`, { coverUrl: cover })).json()).toEqual({ coverUrl: cover });
    // Also when Ada looks at the book through Ben's entry; Ben keeps the cover found.
    const page = async (user: string, id: string) => (await app.inject({ method: 'GET', url: `/api/books/${id}/page`, headers: as(user) })).json<{ page: { coverUrl: string } }>().page.coverUrl;
    expect([await page(ada, his.id), await page(ben, his.id)]).toEqual([cover, found]);
    // Another photo when editing: the first one goes.
    const second = await photoOf(ada);
    expect((await send(ada, 'PUT', `/${hers.id}`, { ...whole, coverUrl: second })).statusCode).toBe(200);
    expect([await status(ada, cover), await status(ada, second)]).toEqual([404, 200]);
  });

  it('goes with the last book using it, and with the account of the person who took it', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ben, ada);
    const cover = await photoOf(ada);
    const hers = await start(ada, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: cover });
    const his = await start(ben, { title: 'Kitchen', author: 'Banana Yoshimoto' });
    await send(ada, 'DELETE', `/${hers.id}`);
    expect(await status(ben, cover)).toBe(200);
    await send(ben, 'DELETE', `/${his.id}`);
    expect(await status(ada, cover)).toBe(404);

    // From the reading list to a started book the photo stays; taken off the list, it goes.
    const moved = await photoOf(ada);
    await send(ada, 'POST', '/list', { title: 'Momo', coverUrl: moved });
    await start(ada, { title: 'Momo', coverUrl: moved });
    expect(await status(ada, moved)).toBe(200);
    const listed = await photoOf(ada);
    const entry = (await send(ada, 'POST', '/list', { title: 'Emma', coverUrl: listed })).json<{ id: string }>().id;
    await send(ada, 'DELETE', `/list/${entry}`);
    expect(await status(ada, listed)).toBe(404);

    // With the account, even while Ben's book uses it; Ben can still edit that book.
    const kept = await photoOf(ada);
    await start(ada, { title: 'Kitchen', author: 'Banana Yoshimoto', coverUrl: kept });
    const again = await start(ben, { title: 'Kitchen', author: 'Banana Yoshimoto' });
    expect(again.coverUrl).toBe(kept);
    await database.pool.query('DELETE FROM users WHERE id = $1', [ada]);
    expect(await status(ben, kept)).toBe(404);
    expect((await send(ben, 'PUT', `/${again.id}`, { ...whole, coverUrl: kept })).statusCode).toBe(200);
  });

  it('is deleted after a day when no book was added with it', async () => {
    const ada = await person('Ada');
    const [unused, used, fresh] = [await photoOf(ada), await photoOf(ada), await photoOf(ada)];
    await start(ada, { title: 'Kitchen', coverUrl: used });
    await database.pool.query(`UPDATE cover_photos SET created_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[])`, [[unused.slice(6), used.slice(6)]]);
    await dropUnusedCovers(database.pool);
    expect([await status(ada, unused), await status(ada, used), await status(ada, fresh)]).toEqual([404, 200, 200]);
  });
});
