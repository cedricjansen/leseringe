import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';
import { filledRings } from './db/books.ts';
import { currentSeason, seasonOf } from './seasons.ts';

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

const person = async (name = 'Reader') => (await createUser(database.pool, { displayName: name })).id;
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, user: string | null, payload?: object) =>
  app.inject({ method, url: `/api/books${url}`, headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) }, ...(payload ? { payload } : {}) });

interface BookJson {
  id: string;
  title: string;
  author: string | null;
  ring: string;
  country: string | null;
  status: string;
  finishedAt: string | null;
  rating: number | null;
  review: string | null;
  season: number | null;
}
async function start(user: string, title = 'Book', ring = 'europe') {
  const country = { europe: 'DE', asia: 'JP', africa: 'NG', oceania: 'NZ', americas: 'CO' }[ring];
  const response = await call('POST', '/', user, { title, ring, country, pages: 300 });
  expect(response.statusCode).toBe(201);
  return response.json<{ book: BookJson }>().book;
}
const finish = (user: string, bookId: string, body: object = {}) => call('POST', `/${bookId}/finish`, user, body);
const sameGroup = async (...users: string[]) => {
  const [admin, ...rest] = users;
  const { group } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: admin ?? '' });
  for (const user of rest) await addMembership(database.pool, { groupId: group.id, userId: user, joinedVia: 'link' });
  return group.id;
};

describe('FR-BOOK-004, FR-BOOK-006: finishing, with neither, either or both of stars and review', () => {
  it('stores the finish time and the season', async () => {
    const me = await person();
    const book = await start(me);
    const response = await finish(me, book.id);
    expect(response.statusCode).toBe(200);
    const done = response.json<{ book: BookJson }>().book;
    expect(done).toMatchObject({ status: 'finished', rating: null, review: null, season: currentSeason() });
    expect(Date.now() - Date.parse(done.finishedAt ?? '')).toBeLessThan(60_000);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'books.finish', result: 'allowed' }));
  });

  it('takes stars only, a review only, or both; cleaned and limited (NFR-SEC-004)', async () => {
    const me = await person();
    const books = [await start(me), await start(me), await start(me)];
    expect((await finish(me, books[0]?.id ?? '', { rating: 4 })).json()).toMatchObject({ book: { rating: 4, review: null } });
    expect((await finish(me, books[1]?.id ?? '', { review: ' So\u{202E} good ' })).json()).toMatchObject({ book: { rating: null, review: 'So good' } });
    expect((await finish(me, books[2]?.id ?? '', { rating: 5, review: 'Wow' })).json()).toMatchObject({ book: { rating: 5, review: 'Wow' } });
    const other = await start(me);
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, { review: 'x'.repeat(501) }, { review: '   ' }, { extra: 1 }]) {
      expect((await finish(me, other.id, bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it('finishes a book only once, and only one\'s own', async () => {
    const me = await person();
    const stranger = await person();
    const book = await start(me);
    expect((await finish(stranger, book.id)).statusCode).toBe(404);
    expect((await finish(me, book.id)).statusCode).toBe(200);
    expect((await finish(me, book.id)).statusCode).toBe(409);
    expect((await finish(null as unknown as string, book.id)).statusCode).toBe(401);
  });
});

describe('FR-BOOK-008: edit, delete and un-finish one\'s own book; nobody else can', () => {
  it('un-finishes: back to started, without stars and review', async () => {
    const me = await person();
    const book = await start(me);
    await finish(me, book.id, { rating: 3, review: 'Fine' });
    const response = await call('POST', `/${book.id}/unfinish`, me, {});
    expect(response.json()).toMatchObject({ book: { status: 'started', finishedAt: null, rating: null, review: null, season: null } });
    expect((await call('POST', `/${book.id}/unfinish`, me, {})).statusCode).toBe(409);
  });

  it('edits title, author, ring, country, stars and review', async () => {
    const me = await person();
    const book = await start(me, 'Typo');
    const edit = { title: 'Title', author: 'Author', coverUrl: null, ring: 'asia', country: 'JP', rating: null, review: null };
    expect((await call('PUT', `/${book.id}`, me, edit)).json()).toMatchObject({ book: { title: 'Title', author: 'Author', ring: 'asia', country: 'JP' } });
    // Stars and review belong to a finished book.
    expect((await call('PUT', `/${book.id}`, me, { ...edit, rating: 4 })).statusCode).toBe(400);
    await finish(me, book.id);
    expect((await call('PUT', `/${book.id}`, me, { ...edit, rating: 4, review: 'Good' })).json()).toMatchObject({ book: { rating: 4, review: 'Good', status: 'finished' } });
    // The country must belong to the ring; fields may be emptied.
    expect((await call('PUT', `/${book.id}`, me, { ...edit, ring: 'europe' })).statusCode).toBe(400);
    expect((await call('PUT', `/${book.id}`, me, { ...edit, author: null, country: 'FR', ring: 'europe' })).json()).toMatchObject({ book: { author: null, country: 'FR', ring: 'europe' } });
    // FR-BOOK-016: a country once chosen can be changed, not removed.
    expect((await call('PUT', `/${book.id}`, me, { ...edit, country: null })).statusCode).toBe(400);
    expect((await call('PUT', `/${book.id}`, me, { ...edit, title: '' })).statusCode).toBe(400);
    expect(events.filter((e) => e.action === 'books.edit').length).toBeGreaterThan(0);
  });

  it('FR-BOOK-016, FR-BOOK-017: an older book may stay without country and pages, and gets them by editing', async () => {
    const me = await person();
    const { rows } = await database.pool.query<{ id: string }>("INSERT INTO books (user_id, title, ring) VALUES ($1, 'Old', 'asia') RETURNING id", [me]);
    const id = rows[0]?.id ?? '';
    const edit = { title: 'Old', author: null, coverUrl: null, ring: 'asia', country: null, rating: null, review: null };
    expect((await call('PUT', `/${id}`, me, edit)).json()).toMatchObject({ book: { country: null, pages: null } });
    expect((await call('PUT', `/${id}`, me, { ...edit, country: 'JP', pages: 412 })).json()).toMatchObject({ book: { country: 'JP', pages: 412 } });
    // Left out, the count stays.
    expect((await call('PUT', `/${id}`, me, { ...edit, country: 'JP' })).json()).toMatchObject({ book: { pages: 412 } });
    for (const pages of [0, 20_001, 1.5, null, '300']) expect((await call('PUT', `/${id}`, me, { ...edit, country: 'JP', pages })).statusCode).toBe(400);
  });

  it('deletes', async () => {
    const me = await person();
    const book = await start(me);
    expect((await call('DELETE', `/${book.id}`, me)).statusCode).toBe(204);
    expect((await call('GET', '/mine', me)).json()).toEqual({ books: [] });
    expect((await call('DELETE', `/${book.id}`, me)).statusCode).toBe(404);
  });

  it('refuses everyone else, even in the same group, with "not found"', async () => {
    const me = await person();
    const mate = await person();
    await sameGroup(me, mate);
    const book = await start(me, 'Mine');
    const edit = { title: 'Hacked', author: null, coverUrl: null, ring: 'asia', country: null, rating: null, review: null };
    expect((await call('PUT', `/${book.id}`, mate, edit)).statusCode).toBe(404);
    expect((await call('POST', `/${book.id}/finish`, mate, {})).statusCode).toBe(404);
    expect((await call('POST', `/${book.id}/unfinish`, mate, {})).statusCode).toBe(404);
    expect((await call('DELETE', `/${book.id}`, mate)).statusCode).toBe(404);
    expect((await call('GET', '/mine', me)).json<{ books: BookJson[] }>().books[0]).toMatchObject({ title: 'Mine', status: 'started' });
    expect((await call('PUT', '/not-an-id', me, edit)).statusCode).toBe(400);
  });
});

describe('FR-RING-002, FR-RING-004, FR-SEASON-002: rings fill with finished books, per season', () => {
  it('a started book leaves its ring grey; finishing it fills the ring; more books keep it filled', async () => {
    const me = await person();
    const first = await start(me, 'First', 'africa');
    const season = currentSeason();
    expect((await filledRings(database.pool, [me], season)).get(me)).toEqual([]);
    await finish(me, first.id);
    expect((await filledRings(database.pool, [me], season)).get(me)).toEqual(['africa']);
    const second = await start(me, 'Second', 'africa');
    await finish(me, second.id);
    expect((await filledRings(database.pool, [me], season)).get(me)).toEqual(['africa']);
    // Un-finishing the first leaves the second: the ring stays filled.
    await call('POST', `/${first.id}/unfinish`, me, {});
    expect((await filledRings(database.pool, [me], season)).get(me)).toEqual(['africa']);
  });

  it('counts a book for the season it was finished in, in Berlin time; each season starts empty', async () => {
    const me = await person();
    const books = [await start(me, 'Old', 'europe'), await start(me, 'New Year', 'asia'), await start(me, 'Later', 'oceania')];
    const times = ['2026-12-01T10:00:00Z', '2027-12-31T23:30:00Z', '2028-06-01T10:00:00Z'];
    for (const [index, book] of books.entries()) {
      await database.pool.query(`UPDATE books SET status = 'finished', finished_at = $2 WHERE id = $1`, [book.id, times[index]]);
    }
    // The SQL and the code agree on the season of each book.
    for (const time of times) expect(seasonOf(new Date(time))).toBe({ '2026-12-01T10:00:00Z': 2027, '2027-12-31T23:30:00Z': 2028, '2028-06-01T10:00:00Z': 2028 }[time]);
    expect((await filledRings(database.pool, [me], 2027)).get(me)).toEqual(['europe']);
    expect((await filledRings(database.pool, [me], 2028)).get(me)?.sort()).toEqual(['asia', 'oceania']);
    expect((await filledRings(database.pool, [me], 2029)).get(me)).toEqual([]);
    // Earlier seasons stay viewable.
    const profile = (await call('GET', `/profile/${me}?season=2027`, me)).json<{ season: number; finished: BookJson[]; rings: string[] }>();
    expect(profile).toMatchObject({ season: 2027, rings: ['europe'] });
    expect(profile.finished.map((b) => b.title)).toEqual(['Old']);
  });
});

describe('FR-PROF-001, FR-GROUP-003: profiles show rings, current and finished books, to people sharing a group', () => {
  it('shows one\'s own profile and a group mate\'s; strangers get "not found"', async () => {
    const me = await person('Me');
    const mate = await person('Mate');
    const stranger = await person('Stranger');
    await sameGroup(me, mate);
    const reading = await start(mate, 'Reading', 'americas');
    const done = await start(mate, 'Done', 'oceania');
    await finish(mate, done.id, { rating: 5, review: 'Loved it' });

    const profile = await call('GET', `/profile/${mate}`, me);
    expect(profile.statusCode).toBe(200);
    expect(profile.json()).toMatchObject({
      user: { id: mate, displayName: 'Mate', you: false },
      season: currentSeason(),
      rings: ['oceania'],
      reading: [{ id: reading.id, title: 'Reading' }],
      finished: [{ id: done.id, title: 'Done', rating: 5, review: 'Loved it' }],
    });
    expect((await call('GET', `/profile/${me}`, me)).json()).toMatchObject({ user: { you: true } });
    expect((await call('GET', `/profile/${mate}`, stranger)).statusCode).toBe(404);
    expect((await call('GET', `/profile/${mate}`, null)).statusCode).toBe(401);
    expect((await call('GET', `/profile/${mate}?season=2026`, me)).statusCode).toBe(400);
  });

  it('NFR-UI-003, FR-PROF-004: the dots and finished books of a group\'s members, for members only', async () => {
    const me = await person();
    const mate = await person();
    const groupId = await sameGroup(me, mate);
    const book = await start(mate, 'Dot', 'asia');
    await finish(mate, book.id);
    const dots = await call('GET', `/groups/${groupId}/rings`, me);
    expect(dots.json()).toEqual({
      season: currentSeason(),
      rings: { [me]: [], [mate]: ['asia'] },
      finished: { [me]: 0, [mate]: 1 },
      byRing: { europe: 0, asia: 1, africa: 0, oceania: 0, americas: 0 },
    });
    expect((await call('GET', `/groups/${groupId}/rings`, await person())).statusCode).toBe(404);
  });

  it('FR-PROF-006: the group\'s books finished this season, by ring, together; books being read do not count', async () => {
    const me = await person();
    const mate = await person();
    const groupId = await sameGroup(me, mate);
    for (const [who, ring] of [[me, 'europe'], [mate, 'europe'], [mate, 'africa']] as const) await finish(who, (await start(who, 'Book', ring)).id);
    await start(me, 'Still reading', 'americas');
    // Someone outside the group does not count.
    const outsider = await person();
    await finish(outsider, (await start(outsider, 'Elsewhere', 'europe')).id);
    const season = (await call('GET', `/groups/${groupId}/rings`, me)).json() as { byRing: Record<string, number> };
    expect(season.byRing).toEqual({ europe: 2, asia: 0, africa: 1, oceania: 0, americas: 0 });
  });
});
