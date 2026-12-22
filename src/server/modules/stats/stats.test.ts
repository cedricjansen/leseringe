import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { currentSeason } from '../books/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  books: { enabled: true, search: false }\n  groups: { enabled: true }\n  stats: { enabled: true }', registry),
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
const stats = (groupId: string, user: string | null) =>
  app.inject({ method: 'GET', url: `/api/stats/groups/${groupId}`, headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) } });
async function group(admin: string, ...members: string[]) {
  const { group: made } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: admin });
  for (const member of members) await addMembership(database.pool, { groupId: made.id, userId: member, joinedVia: 'link' });
  return made.id;
}
const book = (user: string, title: string, finishedAt: string | null, more: { pages?: number; country?: string; pin?: [number, number] } = {}) =>
  database.pool.query(
    `INSERT INTO books (user_id, title, ring, status, started_at, finished_at, pages, country, pin_lon, pin_lat, rating, review)
     VALUES ($1, $2, 'europe', $3, '2026-01-01T10:00:00Z', $4, $5, $6, $7, $8, $9, $10)`,
    [user, title, finishedAt ? 'finished' : 'started', finishedAt, more.pages ?? null, more.country ?? null, more.pin?.[0] ?? null, more.pin?.[1] ?? null, finishedAt ? 4 : null, finishedAt ? 'My secret thoughts' : null],
  );
interface Entry {
  user: { id: string; displayName: string };
  pin: [number, number] | null;
  book: { title: string; pages: number | null; country: string | null };
}
interface Stats {
  season: number;
  reading: Entry[];
  finished: Entry[];
}

describe('FR-STATS-001: the group\'s season for its widgets', () => {
  it('FR-STATS-010, FR-STATS-002: what members read now and finished this season, with pages, country and pin', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const outsider = await person('Olga');
    const groupId = await group(ada, ben);
    const thisSeason = `${String(currentSeason())}-01-05T10:00:00Z`;
    await book(ada, 'Done', thisSeason, { pages: 320, country: 'DE', pin: [13.4, 52.5] });
    await book(ben, 'Unknown length', thisSeason, { country: 'FR' });
    await book(ben, 'Now', null, { pages: 200, country: 'IT' });
    await book(outsider, 'Elsewhere', thisSeason, { pages: 999 });
    await book(ada, 'Another season', `${String(currentSeason() + 1)}-06-05T10:00:00Z`, { pages: 100 });

    const response = await stats(groupId, ben);
    expect(response.statusCode).toBe(200);
    const result = response.json<Stats>();
    expect(result.season).toBe(currentSeason());
    expect(result.reading.map((e) => `${e.user.displayName}: ${e.book.title}`)).toEqual(['Ben: Now']);
    expect(result.finished.map((e) => e.book.title).sort()).toEqual(['Done', 'Unknown length']);
    expect(result.finished.find((e) => e.book.title === 'Done')).toMatchObject({ pin: [13.4, 52.5], book: { pages: 320, country: 'DE' } });
    expect(result.finished.find((e) => e.book.title === 'Unknown length')).toMatchObject({ pin: null, book: { pages: null } });
    // Nothing more than the widgets need.
    expect(response.body).not.toContain('secret');
  });

  it('FR-SEASON-002: a book finished late in 2026 counts for 2027', async () => {
    const ada = await person('Ada');
    const groupId = await group(ada);
    await book(ada, 'Early', '2026-12-20T10:00:00Z', { pages: 100 });
    const { season, finished } = (await stats(groupId, ada)).json<Stats>();
    expect(finished.map((e) => e.book.title)).toEqual(season === 2027 ? ['Early'] : []);
  });

  it('FR-GROUP-012: for members only', async () => {
    const groupId = await group(await person('Ada'));
    expect((await stats(groupId, await person('Olga'))).statusCode).toBe(404);
    expect((await stats(groupId, null)).statusCode).toBe(401);
  });
});
