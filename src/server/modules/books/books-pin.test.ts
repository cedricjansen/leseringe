import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';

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
    config: parseConfig('modules:\n  books: { enabled: true, search: false }', registry),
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
const call = (method: 'GET' | 'PUT' | 'DELETE', url: string, user: string | null, payload?: object) =>
  app.inject({ method, url: `/api/books${url}`, headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) }, ...(payload ? { payload } : {}) });
async function book(user: string, country: string | null, ring = 'europe') {
  const { rows } = await database.pool.query<{ id: string }>(
    `INSERT INTO books (user_id, title, ring, country) VALUES ($1, 'Dune', $2, $3) RETURNING id`,
    [user, ring, country],
  );
  return rows[0]?.id ?? '';
}
const pinsSeenBy = async (user: string) =>
  (await call('GET', '/map', user)).json<{ pins: { book: { id: string }; pin: [number, number] | null }[] }>().pins.map((p) => p.pin);

// Places inside and outside countries' borders.
const BERLIN = { lon: 13.4, lat: 52.52 };
const PARIS = { lon: 2.35, lat: 48.86 };
const NORTH_SEA = { lon: 4, lat: 55 };

describe('FR-MAP-006: one\'s own pins can be moved, only within the book\'s country', () => {
  it('moves the pin inside the country; everyone sharing a group sees it there', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const { group: made } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: ada });
    await addMembership(database.pool, { groupId: made.id, userId: ben, joinedVia: 'link' });
    const bookId = await book(ada, 'DE');
    expect(await pinsSeenBy(ben)).toEqual([null]);

    const moved = await call('PUT', `/${bookId}/pin`, ada, BERLIN);
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toEqual({ pin: [13.4, 52.52] });
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'books.pin', actorId: ada, targetId: bookId, result: 'allowed' }));
    expect(await pinsSeenBy(ben)).toEqual([[13.4, 52.52]]);

    expect((await call('DELETE', `/${bookId}/pin`, ada)).json()).toEqual({ pin: null });
    expect(await pinsSeenBy(ada)).toEqual([null]);
  });

  it('refuses places outside the country, books without one, and other people\'s books', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const german = await book(ada, 'DE');
    const nowhere = await book(ada, null);
    expect((await call('PUT', `/${german}/pin`, ada, PARIS)).json()).toEqual({ error: 'outside_country' });
    expect((await call('PUT', `/${german}/pin`, ada, NORTH_SEA)).statusCode).toBe(400);
    expect((await call('PUT', `/${nowhere}/pin`, ada, BERLIN)).statusCode).toBe(400);
    expect((await call('PUT', `/${german}/pin`, ben, BERLIN)).statusCode).toBe(404);
    expect((await call('DELETE', `/${german}/pin`, ben)).statusCode).toBe(404);
    expect((await call('PUT', `/${german}/pin`, null, BERLIN)).statusCode).toBe(401);
    expect((await call('PUT', `/${german}/pin`, ada, { lon: 200, lat: 0 })).statusCode).toBe(400);
    expect((await call('PUT', `/${german}/pin`, ada, { lon: '13', lat: 52 })).statusCode).toBe(400);
    expect(await pinsSeenBy(ada)).toEqual([null, null]);
  });

  it('puts the pin back when the book\'s country changes, keeps it otherwise', async () => {
    const ada = await person('Ada');
    const bookId = await book(ada, 'DE');
    await call('PUT', `/${bookId}/pin`, ada, BERLIN);
    const edit = (country: string) =>
      call('PUT', `/${bookId}`, ada, { title: 'Dune 2', author: null, coverUrl: null, ring: 'europe', country, rating: null, review: null });
    expect((await edit('DE')).statusCode).toBe(200);
    expect(await pinsSeenBy(ada)).toEqual([[13.4, 52.52]]);
    expect((await edit('FR')).statusCode).toBe(200);
    expect(await pinsSeenBy(ada)).toEqual([null]);
  });

  it('gives a country\'s borders to signed-in people, small countries and Gibraltar too', async () => {
    const ada = await person('Ada');
    for (const country of ['DE', 'VA', 'MC', 'SG', 'GI', 'RU']) {
      const border = await call('GET', `/borders/${country}`, ada);
      expect(border.statusCode, country).toBe(200);
      expect(border.json<{ type: string; coordinates: unknown[] }>()).toMatchObject({ type: 'MultiPolygon' });
    }
    expect((await call('GET', '/borders/XX', ada)).statusCode).toBe(404);
    expect((await call('GET', '/borders/de', ada)).statusCode).toBe(400);
    expect((await call('GET', '/borders/DE', null)).statusCode).toBe(401);
  });
});
