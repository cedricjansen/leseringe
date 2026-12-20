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
async function read(user: string, title: string, author: string | null, rating: number | null, finished = true) {
  await database.pool.query(
    `INSERT INTO books (user_id, title, author, ring, status, started_at, finished_at, rating) VALUES ($1, $2, $3, 'asia', $4, now() - interval '2 days', $5, $6)`,
    [user, title, author, finished ? 'finished' : 'started', finished ? new Date() : null, finished ? rating : null],
  );
}
interface Suggestions {
  suggestions: { title: string; author: string | null; rating: number | null; readers: number }[];
}
const suggestionsFor = async (user: string | null) =>
  app.inject({ method: 'GET', url: '/api/books/suggestions', headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) } });

describe('FR-STATUS-003: "What\'s next?" offers books the user\'s groups finished', () => {
  it('lists finished books of people sharing a group, best rated first, without the user\'s own books', async () => {
    const [ada, ben, cleo, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Stranger')];
    await group(ada, ben, cleo);
    await read(ben, 'Pachinko', 'Min Jin Lee', 5);
    await read(cleo, 'pachinko', 'min jin lee', 3);
    await read(ben, 'Americanah', null, null);
    await read(cleo, 'Momo', 'Michael Ende', 5);
    await read(ben, 'Still Reading', null, null, false);
    await read(ben, 'Already Mine', 'Someone', 5);
    await read(ada, 'already mine', 'someone', null, false);
    await read(stranger, 'Secret', null, 5);

    const response = await suggestionsFor(ada);
    expect(response.statusCode).toBe(200);
    const { suggestions } = response.json<Suggestions>();
    // Momo (5 from one) before Pachinko (4 from two, counted once); unrated last.
    expect(suggestions.map((s) => s.title)).toEqual(['Momo', 'Pachinko', 'Americanah']);
    expect(suggestions[1]).toMatchObject({ rating: 4, readers: 2 });
    expect(suggestions[2]?.rating).toBeNull();
  });

  it('offers at most five, nothing without a group, and needs sign-in', async () => {
    const [ada, ben, loner] = [await person('Ada'), await person('Ben'), await person('Loner')];
    await group(ada, ben);
    for (let i = 0; i < 7; i++) await read(ben, `Book ${String(i)}`, null, 4);
    expect((await suggestionsFor(ada)).json<Suggestions>().suggestions).toHaveLength(5);
    expect((await suggestionsFor(loner)).json<Suggestions>().suggestions).toEqual([]);
    expect((await suggestionsFor(null)).statusCode).toBe(401);
  });
});
