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
const as = (user: string) => ({ ...sameOrigin, 'x-test-user': user });
const seen = async (user: string) => (await app.inject({ method: 'POST', url: '/api/books/board/seen', headers: as(user), payload: {} })).json<{ before: string | null }>().before;
const unseen = async (user: string) => (await app.inject({ method: 'GET', url: '/api/books/board/unseen', headers: as(user) })).json<{ unseen: boolean }>().unseen;
const start = async (user: string, title: string) =>
  (await app.inject({ method: 'POST', url: '/api/books', headers: as(user), payload: { title, ring: 'europe', country: 'DE', pages: 300 } })).json<{ book: { id: string } }>().book.id;

describe('FR-BOARD-007: what is new since the last visit', () => {
  it('opening Activity answers when it was opened before and clears the dot; others\' new entries bring it back, one\'s own never', async () => {
    const [ada, ben, stranger] = [await person('Ada'), await person('Ben'), await person('Stranger')];
    const { group } = await createGroup(database.pool, { name: 'Readers', creatorId: ada });
    await addMembership(database.pool, { groupId: group.id, userId: ben, joinedVia: 'link' });

    expect(await seen(ada)).toBeNull();
    expect(await unseen(ada)).toBe(false);
    await start(ada, 'Mine');
    await start(stranger, 'Not shared');
    expect(await unseen(ada)).toBe(false);
    const book = await start(ben, 'Pachinko');
    expect(await unseen(ada)).toBe(true);

    const before = await seen(ada);
    expect(before).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await unseen(ada)).toBe(false);
    // A finish is news again.
    await app.inject({ method: 'POST', url: `/api/books/${book}/finish`, headers: as(ben), payload: {} });
    expect(await unseen(ada)).toBe(true);
    expect(new Date((await seen(ada)) ?? 0).getTime()).toBeGreaterThan(new Date(before ?? 0).getTime());
    expect((await app.inject({ method: 'POST', url: '/api/books/board/seen', headers: sameOrigin, payload: {} })).statusCode).toBe(401);
  });
});
