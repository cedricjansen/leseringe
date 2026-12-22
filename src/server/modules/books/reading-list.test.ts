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
    config: parseConfig('modules:\n  books: { enabled: true, search: false }', registry),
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
interface Entry {
  id: string;
  title: string;
  note: string | null;
  from: { id: string; displayName: string } | null;
  also: { displayName: string }[];
  readAt: string | null;
}
const listOf = async (user: string) => (await app.inject({ method: 'GET', url: '/api/books/list', headers: as(user) })).json<{ entries: Entry[]; rings: string[] }>();
const add = async (user: string, body: object) => app.inject({ method: 'POST', url: '/api/books/list', headers: as(user), payload: body });
const idOf = async (user: string, body: object) => (await add(user, body)).json<{ id: string }>().id;
const start = async (user: string, body: object) => app.inject({ method: 'POST', url: '/api/books', headers: as(user), payload: { ring: 'asia', country: 'JP', pages: 200, ...body } });
const get = async (user: string, url: string) => app.inject({ method: 'GET', url, headers: as(user) });

describe('FR-LIST-001 to FR-LIST-008: the reading list', () => {
  it('FR-LIST-001, FR-LIST-002, FR-LIST-003: keeps a title alone or a whole book, each book once, newest first', async () => {
    const ada = await person('Ada');
    expect((await add(ada, { title: 'That book about octopuses', note: 'Saw it at the airport' })).statusCode).toBe(201);
    // Newest first by the order of adding, also when the clock is set back in between.
    await database.pool.query(`UPDATE reading_list SET added_at = now() + interval '1 hour' WHERE user_id = $1`, [ada]);
    expect((await add(ada, { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia', country: 'KR', pages: 490 })).statusCode).toBe(201);
    expect((await add(ada, { title: 'pachinko!', author: 'min jin lee' })).statusCode).toBe(200);
    const { entries } = await listOf(ada);
    expect(entries.map((e) => e.title)).toEqual(['Pachinko', 'That book about octopuses']);
    expect(entries[0]).toMatchObject({ author: 'Min Jin Lee', ring: 'asia', country: 'KR', pages: 490, note: null, from: null, also: [], readAt: null });
    expect(entries[1]).toMatchObject({ ring: null, note: 'Saw it at the airport' });
  });

  it('NFR-SEC-002: refuses an empty title, a country outside its ring, strange covers and unknown fields', async () => {
    const ada = await person('Ada');
    for (const body of [{ title: ' ' }, { title: 'A', country: 'JP' }, { title: 'A', ring: 'europe', country: 'JP' }, { title: 'A', coverUrl: 'https://example.org/a.jpg' }, { title: 'A', user: ada }, { title: 'A', note: 'x'.repeat(501) }])
      expect((await add(ada, body)).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/books/list', headers: sameOrigin })).statusCode).toBe(401);
  });

  it('FR-LIST-002, FR-LIST-008, FR-GROUP-003: names whom it came from and who else wants it, only within shared groups', async () => {
    const [ada, ben, cleo, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Stranger')];
    await group(ada, ben, cleo);
    await add(cleo, { title: 'Momo', author: 'Michael Ende' });
    await add(stranger, { title: 'Momo', author: 'Michael Ende' });
    await add(ada, { title: 'Momo', author: 'Michael Ende', from: ben });
    await add(ada, { title: 'Kitchen', from: stranger });
    const { entries } = await listOf(ada);
    expect(entries.map((e) => [e.title, e.from?.displayName ?? null, e.also.map((p) => p.displayName)])).toEqual([
      ['Kitchen', null, []],
      ['Momo', 'Ben', ['Cleo']],
    ]);
    const page = (await get(ada, '/api/books/page?title=Momo&author=Michael%20Ende')).json<{ page: { wanted: { displayName: string }[] } }>();
    expect(page.page.wanted.map((p) => p.displayName)).toEqual(['Cleo']);
  });

  it('FR-LIST-003, FR-LIST-008: people sharing a group see the list on the profile, never the notes; strangers nothing', async () => {
    const [ada, ben, stranger] = [await person('Ada'), await person('Ben'), await person('Stranger')];
    await group(ada, ben);
    await add(ada, { title: 'Momo', note: 'my secret', from: ben });
    const read = await idOf(ada, { title: 'Long ago' });
    await app.inject({ method: 'PUT', url: `/api/books/list/${read}/read`, headers: as(ada), payload: { read: true } });
    const seen = await get(ben, `/api/books/profile/${ada}`);
    expect(seen.json<{ list: { title: string }[] }>().list.map((b) => b.title)).toEqual(['Momo']);
    expect(seen.body).not.toContain('my secret');
    expect(seen.json<{ list: object[] }>().list[0]).not.toHaveProperty('from');
    expect((await get(stranger, `/api/books/profile/${ada}`)).statusCode).toBe(404);
  });

  it('NFR-SEC-001: nobody changes someone else\'s entry', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const entry = await idOf(ada, { title: 'Momo' });
    const url = `/api/books/list/${entry}`;
    expect((await app.inject({ method: 'PUT', url, headers: as(ben), payload: { note: 'x' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: `${url}/read`, headers: as(ben), payload: { read: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url, headers: as(ben) })).statusCode).toBe(404);
    await start(ben, { title: 'Something else', listEntry: entry });
    expect((await listOf(ada)).entries).toMatchObject([{ title: 'Momo', note: null, readAt: null }]);
    expect((await app.inject({ method: 'PUT', url, headers: as(ada), payload: { note: 'Dad has a copy' } })).statusCode).toBe(204);
    expect((await listOf(ada)).entries[0]?.note).toBe('Dad has a copy');
    expect((await app.inject({ method: 'DELETE', url, headers: as(ada) })).statusCode).toBe(204);
    expect((await listOf(ada)).entries).toEqual([]);
  });

  it('FR-LIST-004: starting a book takes it off the list, also under another title', async () => {
    const ada = await person('Ada');
    await add(ada, { title: 'Kitchen', author: 'Banana Yoshimoto' });
    const own = await idOf(ada, { title: 'That book about octopuses' });
    await add(ada, { title: 'Momo' });
    expect((await start(ada, { title: 'kitchen', author: 'Banana Yoshimoto' })).statusCode).toBe(201);
    expect((await start(ada, { title: 'The Soul of an Octopus', listEntry: own })).statusCode).toBe(201);
    expect((await listOf(ada)).entries.map((e) => e.title)).toEqual(['Momo']);
  });

  it('FR-LIST-005: ticked off without counting, undone, or counted as a finished book with one entry on Activity', async () => {
    const ada = await person('Ada');
    const entry = await idOf(ada, { title: 'Momo' });
    const tick = async (read: boolean) => app.inject({ method: 'PUT', url: `/api/books/list/${entry}/read`, headers: as(ada), payload: { read } });
    expect((await tick(true)).statusCode).toBe(204);
    let mine = await listOf(ada);
    expect(mine.entries[0]?.readAt).not.toBeNull();
    expect(mine.rings).toEqual([]);
    await tick(false);
    expect((await listOf(ada)).entries[0]?.readAt).toBeNull();

    const counted = await start(ada, { title: 'Momo', listEntry: entry, finished: { rating: 5, review: 'Lovely' } });
    expect(counted.json()).toMatchObject({ book: { status: 'finished', rating: 5, review: 'Lovely' } });
    mine = await listOf(ada);
    expect(mine).toEqual({ entries: [], rings: ['asia'] });
    const { events } = (await get(ada, '/api/books/board')).json<{ events: { kind: string }[] }>();
    expect(events.map((e) => e.kind).filter((k) => k === 'started' || k === 'finished')).toEqual(['finished']);
  });
});
