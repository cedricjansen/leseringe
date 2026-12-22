import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { NotAPhotoError } from '../../core/image.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';
import { makePhoto, PHOTO_SIZE } from './image.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;
let events: AuditEvent[] = [];

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  photos: { enabled: true, uploadsPerHour: 8 }', registry),
    registry,
    version: '1.0.0-abcdef0',
    audit: { record: async (event) => void events.push(event) },
    logger: createLogger(() => undefined),
  });
});
afterAll(async () => {
  await app.close();
  await database.drop();
});
beforeEach(() => {
  events = [];
});

const person = async (name: string) => (await createUser(database.pool, { displayName: name })).id;
/** A photo as a phone takes it: 1200 x 800, with GPS location and camera in its metadata. */
const phonePhoto = () =>
  sharp({ create: { width: 1200, height: 800, channels: 3, background: '#3366cc' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'PhoneMaker', Model: 'Phone 15' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 31/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '13/1 24/1 0/1' } })
    .toBuffer();
const upload = (user: string, body: Buffer | string, type = 'image/jpeg') =>
  app.inject({ method: 'PUT', url: '/api/photos/me', headers: { ...sameOrigin, 'x-test-user': user, 'content-type': type }, payload: body });
const get = (user: string, path: string) => app.inject({ method: 'GET', url: `/api/photos${path}`, headers: { ...sameOrigin, 'x-test-user': user } });

describe('NFR-SEC-010: uploaded photos are checked, re-encoded and stripped', () => {
  it('makes a small square JPEG without the upload\'s location or camera', async () => {
    const original = await phonePhoto();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const photo = await makePhoto(original);
    const meta = await sharp(photo).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: PHOTO_SIZE, height: PHOTO_SIZE });
    expect(meta.exif).toBeUndefined();
    expect(photo.includes('PhoneMaker')).toBe(false);
  });
  it('accepts PNG and WebP, judged by content; refuses anything else', async () => {
    const png = await sharp({ create: { width: 50, height: 90, channels: 4, background: '#0000' } }).png().toBuffer();
    expect((await sharp(await makePhoto(png)).metadata()).format).toBe('jpeg');
    await expect(makePhoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toBeInstanceOf(NotAPhotoError);
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).gif().toBuffer();
    await expect(makePhoto(gif)).rejects.toBeInstanceOf(NotAPhotoError);
    await expect(makePhoto(Buffer.from('not an image'))).rejects.toBeInstanceOf(NotAPhotoError);
  });
});

describe('FR-PROF-002, FR-GROUP-003: a profile photo, seen only by one\'s groups', () => {
  it('sets, shows, replaces and removes one\'s own photo, each change audited', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const stranger = await person('Stranger');
    const { group } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: ada });
    await addMembership(database.pool, { groupId: group.id, userId: ben, joinedVia: 'link' });

    expect((await get(ben, '')).json()).toEqual({ photos: {} });
    const set = await upload(ada, await phonePhoto());
    expect(set.statusCode).toBe(200);
    const { version } = set.json<{ version: string }>();
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'photos.set', actorId: ada, result: 'allowed' }));
    expect((await get(ben, '')).json()).toEqual({ photos: { [ada]: version } });
    expect((await get(stranger, '')).json()).toEqual({ photos: {} });

    const seen = await get(ben, `/${ada}?v=${version}`);
    expect(seen.statusCode).toBe(200);
    expect(seen.headers['content-type']).toBe('image/jpeg');
    expect(seen.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect((await sharp(seen.rawPayload).metadata()).width).toBe(PHOTO_SIZE);
    expect((await get(ben, `/${ada}`)).headers['cache-control']).toBe('private, no-cache');
    expect((await get(stranger, `/${ada}`)).statusCode).toBe(404);
    expect((await get(ada, `/${ada}`)).statusCode).toBe(200);

    const again = (await upload(ada, await phonePhoto())).json<{ version: string }>();
    expect(again.version).not.toBe(version);
    const removed = await app.inject({ method: 'DELETE', url: '/api/photos/me', headers: { ...sameOrigin, 'x-test-user': ada } });
    expect(removed.json()).toEqual({ version: null });
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'photos.remove', actorId: ada }));
    expect((await get(ben, `/${ada}`)).statusCode).toBe(404);
  });

  it('refuses what is not a photo, too large uploads and the signed-out', async () => {
    const ada = await person('Ada');
    expect((await upload(ada, 'plain text')).json()).toEqual({ error: 'not_a_photo' });
    expect((await upload(ada, Buffer.from('<svg/>'), 'image/svg+xml')).statusCode).toBe(415);
    expect((await upload(ada, Buffer.alloc(9_000_000))).statusCode).toBe(413);
    const anonymous = await app.inject({ method: 'PUT', url: '/api/photos/me', headers: { ...sameOrigin, 'content-type': 'image/jpeg' }, payload: await phonePhoto() });
    expect(anonymous.statusCode).toBe(401);
    expect((await get(ada, '/not-an-id')).statusCode).toBe(400);
  });

  it('limits how many photos are sent in an hour (the tests above used some)', async () => {
    const ada = await person('Ada');
    const photo = await phonePhoto();
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) codes.push((await upload(ada, photo)).statusCode);
    expect(codes).toContain(200);
    expect(codes.at(-1)).toBe(429);
  });
});
