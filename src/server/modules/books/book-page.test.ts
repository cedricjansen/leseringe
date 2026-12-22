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
import { cachedDetails, saveDetails } from './db/pages.ts';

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
  return made.id;
}
async function read(user: string, title: string, author: string | null, rating: number | null, finished = true, isbn: string | null = null, review: string | null = null) {
  const { rows } = await database.pool.query<{ id: string }>(
    `INSERT INTO books (user_id, title, author, ring, country, status, started_at, finished_at, rating, review, isbn)
     VALUES ($1, $2, $3, 'asia', 'KR', $4, now() - interval '2 days', $5, $6, $7, $8) RETURNING id`,
    [user, title, author, finished ? 'finished' : 'started', finished ? new Date() : null, finished ? rating : null, finished ? review : null, isbn],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('Book not saved.');
  return id;
}
interface Page {
  page: {
    title: string;
    isbn: string | null;
    rating: { average: number; count: number } | null;
    readers: { user: { displayName: string }; status: string; rating: number | null; review: string | null; country: string | null }[];
    mine: { bookId: string; status: string } | null;
  };
}
const pageOf = async (user: string, bookId: string, group = 'all') =>
  app.inject({ method: 'GET', url: `/api/books/${bookId}/page?group=${group}`, headers: { ...sameOrigin, 'x-test-user': user } });

describe('FR-PAGE-001, FR-PAGE-003, FR-PAGE-004, FR-PAGE-007: a book\'s page', () => {
  it('gathers everyone in the viewer\'s groups with the same book, their stars and reviews, and the average', async () => {
    const [ada, ben, cleo, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Stranger')];
    await group(ada, ben, cleo);
    const bens = await read(ben, 'Pachinko', 'Min Jin Lee', 5, true, null, 'Wonderful');
    // FR-PAGE-007: the same title and author, written differently.
    await read(cleo, 'pachinko!', 'Min-Jin Lee', 4);
    await read(ada, 'PACHINKO', 'min jin lee', null, false);
    // FR-GROUP-003: someone outside the viewer's groups never shows.
    await read(stranger, 'Pachinko', 'Min Jin Lee', 1, true, null, 'Secret');

    const answer = await pageOf(ada, bens);
    expect(answer.statusCode).toBe(200);
    const { page } = answer.json<Page>();
    expect(page.title).toBe('Pachinko');
    expect(page.readers.map((r) => [r.user.displayName, r.status, r.rating, r.review, r.country])).toEqual([
      ['Ada', 'started', null, null, 'KR'],
      ['Ben', 'finished', 5, 'Wonderful', 'KR'],
      ['Cleo', 'finished', 4, null, 'KR'],
    ]);
    expect(page.rating).toEqual({ average: 4.5, count: 2 });
    expect(page.mine?.status).toBe('started');
    expect(JSON.stringify(page)).not.toContain('Secret');
  });

  it('matches by ISBN even when the titles differ, and gives the ISBN', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const mine = await read(ada, 'Der Name der Rose', 'Umberto Eco', 5, true, '9783423105514');
    await read(ben, 'Il nome della rosa', 'Umberto Eco', 3, true, '9783423105514');
    const { page } = (await pageOf(ada, mine)).json<Page>();
    expect(page.readers.map((r) => r.user.displayName)).toEqual(['Ada', 'Ben']);
    expect(page.isbn).toBe('9783423105514');
  });

  it('FR-GROUP-004: follows the chosen group; all groups shows everyone the viewer can see', async () => {
    const [ada, ben, cleo] = [await person('Ada'), await person('Ben'), await person('Cleo')];
    const withBen = await group(ada, ben);
    await group(ada, cleo);
    const book = await read(ada, 'Momo', 'Michael Ende', 5);
    await read(ben, 'Momo', 'Michael Ende', 3);
    await read(cleo, 'Momo', 'Michael Ende', 4);
    const names = async (g: string) => (await pageOf(ada, book, g)).json<Page>().page.readers.map((r) => r.user.displayName);
    expect(await names(withBen)).toEqual(['Ada', 'Ben']);
    expect(await names('all')).toEqual(['Ada', 'Ben', 'Cleo']);
    expect((await pageOf(ada, book, withBen)).json<Page>().page.rating).toEqual({ average: 4, count: 2 });
  });

  it('FR-GROUP-003: an entry of someone outside the viewer\'s groups, or a group they are not in, is not found', async () => {
    const [ada, stranger] = [await person('Ada'), await person('Stranger')];
    const theirs = await read(stranger, 'Hidden', null, 5);
    const theirGroup = await group(stranger);
    expect((await pageOf(ada, theirs)).statusCode).toBe(404);
    const own = await read(ada, 'Visible', null, 5);
    expect((await pageOf(ada, own, theirGroup)).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/books/${own}/page`, headers: sameOrigin })).statusCode).toBe(401);
  });

  it('FR-PAGE-002: without the book services, details are empty, not an error', async () => {
    const ada = await person('Ada');
    const own = await read(ada, 'Quiet', null, null);
    const answer = await app.inject({ method: 'GET', url: `/api/books/${own}/details`, headers: { ...sameOrigin, 'x-test-user': ada } });
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({ details: {}, coverUrl: null });
  });

  it('FR-PAGE-002: kept details are used for a month, an empty answer for a day', async () => {
    await saveDetails(database.pool, 'isbn:0000000000001', { publisher: 'Kept' });
    await saveDetails(database.pool, 'isbn:0000000000002', {});
    expect(await cachedDetails(database.pool, 'isbn:0000000000001', 30 * 86_400_000, 86_400_000)).toEqual({ publisher: 'Kept' });
    await database.pool.query(`UPDATE book_details SET fetched_at = now() - interval '2 days'`);
    expect(await cachedDetails(database.pool, 'isbn:0000000000001', 30 * 86_400_000, 86_400_000)).toEqual({ publisher: 'Kept' });
    expect(await cachedDetails(database.pool, 'isbn:0000000000002', 30 * 86_400_000, 86_400_000)).toBeNull();
    expect(await cachedDetails(database.pool, 'isbn:missing', 30 * 86_400_000, 86_400_000)).toBeNull();
  });
});

describe('FR-PAGE-001: a search result\'s page, before anyone started the book', () => {
  it('names the book by title, author and ISBN; shows who in the groups has it', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    await read(ben, 'Kafka am Strand', 'Haruki Murakami', 4);
    const url = `/api/books/page?title=${encodeURIComponent('Kafka am Strand')}&author=${encodeURIComponent('Haruki Murakami')}&isbn=9783832180478`;
    const answer = await app.inject({ method: 'GET', url, headers: { ...sameOrigin, 'x-test-user': ada } });
    expect(answer.statusCode).toBe(200);
    const { page } = answer.json<Page>();
    expect(page.title).toBe('Kafka am Strand');
    expect(page.isbn).toBe('9783832180478');
    expect(page.readers.map((r) => r.user.displayName)).toEqual(['Ben']);
    expect(page.mine).toBeNull();
  });

  it('refuses a broken ISBN or an outside cover address', async () => {
    const ada = await person('Ada');
    const ask = (query: string) => app.inject({ method: 'GET', url: `/api/books/page?title=X&${query}`, headers: { ...sameOrigin, 'x-test-user': ada } });
    expect((await ask('isbn=9781455563938')).statusCode).toBe(400);
    expect((await ask(`coverUrl=${encodeURIComponent('https://evil.example/x.jpg')}`)).statusCode).toBe(400);
  });
});
