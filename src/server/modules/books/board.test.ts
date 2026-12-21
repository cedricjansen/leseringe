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
import { formatCursor, parseCursor } from './db/books.ts';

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
const call = (method: 'GET' | 'POST' | 'PUT', url: string, user: string | null, payload?: object) =>
  app.inject({ method, url: `/api/books${url}`, headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) }, ...(payload ? { payload } : {}) });
async function group(admin: string, ...members: string[]) {
  const { group: made } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: admin });
  for (const member of members) await addMembership(database.pool, { groupId: made.id, userId: member, joinedVia: 'link' });
  return made.id;
}
/** A book started and maybe finished at given times. */
async function book(user: string, title: string, startedAt: string, finishedAt?: string, ring = 'asia') {
  const { rows } = await database.pool.query<{ id: string }>(
    `INSERT INTO books (user_id, title, ring, status, started_at, finished_at) VALUES ($1, $2, $6, $3, $4, $5) RETURNING id`,
    [user, title, finishedAt ? 'finished' : 'started', startedAt, finishedAt ?? null, ring],
  );
  return rows[0]?.id ?? '';
}
interface Board {
  events: { id: string; kind: string; at: string; user: { displayName: string }; book: { title: string } }[];
  next: string | null;
}
const board = async (user: string, query = '') => (await call('GET', `/board${query}`, user)).json<Board>();
const lines = (b: Board) => b.events.map((e) => `${e.user.displayName}:${e.book.title}:${e.kind}`);

describe('FR-BOARD-003: a timeline, newest first; starting and finishing are separate entries', () => {
  it('lists the group\'s books by time, with who and when', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const groupId = await group(ada, ben);
    await book(ada, 'Old', '2027-01-05T10:00:00Z', '2027-02-01T10:00:00Z');
    await book(ben, 'New', '2027-03-01T10:00:00Z');
    const result = await board(ada, `?group=${groupId}`);
    // FR-BOARD-008: Ada's first Asia book of the season is a milestone too, shown above its finish.
    expect(lines(result)).toEqual(['Ben:New:started', 'Ada:Old:ring', 'Ada:Old:finished', 'Ada:Old:started']);
    expect(result.events[0]?.at).toBe('2027-03-01T10:00:00.000000Z');
    expect(result.next).toBeNull();
  });
});

describe('FR-GROUP-004, FR-GROUP-003, FR-BOARD-001: one group or all groups; only people sharing a group', () => {
  it('shows each entry once in "all", even for someone sharing two groups; never strangers', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const cleo = await person('Cleo');
    const stranger = await person('Stranger');
    const first = await group(ada, ben);
    const second = await group(ada, ben, cleo);
    await book(ben, 'Shared', '2027-04-01T10:00:00Z');
    await book(cleo, 'Second only', '2027-04-02T10:00:00Z');
    await book(stranger, 'Secret', '2027-04-03T10:00:00Z');

    expect(lines(await board(ada))).toEqual(['Cleo:Second only:started', 'Ben:Shared:started']);
    expect(lines(await board(ada, '?group=all'))).toEqual(['Cleo:Second only:started', 'Ben:Shared:started']);
    expect(lines(await board(ada, `?group=${first}`))).toEqual(['Ben:Shared:started']);
    expect(lines(await board(ada, `?group=${second}`))).toEqual(['Cleo:Second only:started', 'Ben:Shared:started']);
    // A new book shows on the next request.
    await book(ben, 'Brand new', '2027-04-05T10:00:00Z');
    expect(lines(await board(ada, `?group=${first}`))[0]).toBe('Ben:Brand new:started');
  });

  it('refuses a group the user is not in with "not found"; signed-out users are refused', async () => {
    const ada = await person('Ada');
    const other = await group(await person('Owner'));
    expect((await call('GET', `/board?group=${other}`, ada)).statusCode).toBe(404);
    expect((await call('GET', '/board', null)).statusCode).toBe(401);
    expect((await call('GET', '/board?group=nope', ada)).statusCode).toBe(400);
  });

  it('shows one\'s own books without any group', async () => {
    const loner = await person('Loner');
    await book(loner, 'Mine', '2027-05-01T10:00:00Z');
    expect(lines(await board(loner))).toEqual(['Loner:Mine:started']);
  });
});

describe('FR-BOARD-003: older entries in pages, none skipped or repeated', () => {
  it('pages through 45 entries, including several at the same moment', async () => {
    const reader = await person('Reader');
    for (let i = 0; i < 40; i++) await book(reader, `Book ${String(i).padStart(2, '0')}`, `2027-06-${String(1 + (i % 20)).padStart(2, '0')}T10:00:00Z`);
    // Five more within the same microsecond.
    for (let i = 0; i < 5; i++) await book(reader, `Same ${String(i)}`, '2027-06-30T10:00:00.123456Z');
    const seen: string[] = [];
    let next: string | null = '';
    let pages = 0;
    while (next !== null) {
      const page: Board = await board(reader, next ? `?after=${encodeURIComponent(next)}` : '');
      seen.push(...page.events.map((e) => e.id));
      next = page.next;
      pages++;
    }
    expect(pages).toBe(3);
    expect(seen).toHaveLength(45);
    expect(new Set(seen).size).toBe(45);
  });

  it('refuses a made-up cursor', async () => {
    const reader = await person('Reader');
    for (const bad of ['x', '2027-06-01T10:00:00Z_started_abc', "2027-06-01T10:00:00.000000Z_started_00000000-0000-0000-0000-000000000000' OR 1=1"]) {
      expect((await call('GET', `/board?after=${encodeURIComponent(bad)}`, reader)).statusCode, bad).toBe(400);
    }
    const cursor = { at: '2027-06-01T10:00:00.000000Z', kind: 'finished' as const, bookId: '7d3e4a1c-2b5f-4c6d-8e9f-0a1b2c3d4e5f' };
    expect(parseCursor(formatCursor(cursor))).toEqual(cursor);
  });
});

describe('FR-MAP-002, FR-GROUP-004, FR-GROUP-003: the map\'s pins for one group or all, never strangers', () => {
  interface Pins {
    pins: { user: { displayName: string }; book: { title: string; ring: string; status: string } }[];
  }
  const pins = async (user: string, query = '') => (await call('GET', `/map${query}`, user)).json<Pins>().pins.map((p) => `${p.user.displayName}:${p.book.title}:${p.book.status}`);

  it('shows the group\'s books, started and finished, each once in "all"', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const cleo = await person('Cleo');
    const stranger = await person('Stranger');
    const first = await group(ada, ben);
    await group(ada, ben, cleo);
    await book(ben, 'Dune', '2027-01-01T10:00:00Z', '2027-02-01T10:00:00Z');
    await book(cleo, 'Emma', '2027-03-01T10:00:00Z');
    await book(stranger, 'Secret', '2027-04-01T10:00:00Z');
    expect(await pins(ada)).toEqual(['Cleo:Emma:started', 'Ben:Dune:finished']);
    expect(await pins(ada, `?group=${first}`)).toEqual(['Ben:Dune:finished']);
    expect(await pins(stranger)).toEqual(['Stranger:Secret:started']);
    expect((await call('GET', `/map?group=${first}`, stranger)).statusCode).toBe(404);
    expect((await call('GET', '/map', null)).statusCode).toBe(401);
  });
});

describe('FR-BOARD-008: milestones', () => {
  it('the first ring of a season, the third, and all five; gone when the finish goes', async () => {
    const ada = await person('Ada');
    const rings = ['europe', 'africa', 'americas', 'asia', 'oceania'];
    const ids: string[] = [];
    for (const [index, ring] of rings.entries()) {
      ids.push(await book(ada, `B${String(index)}`, `2027-0${String(index + 1)}-01T10:00:00Z`, `2027-0${String(index + 1)}-02T10:00:00Z`, ring));
    }
    // A second Europe book is no milestone; a 2028 book starts the next season's rings.
    await book(ada, 'Again', '2027-07-01T10:00:00Z', '2027-07-02T10:00:00Z', 'europe');
    await book(ada, 'Next', '2028-01-01T10:00:00Z', '2028-01-05T10:00:00Z', 'europe');
    const milestones = (b: Board) => lines(b).filter((l) => l.endsWith(':ring') || l.endsWith(':rings'));
    // Owner's rule: the first ring, the third and all five; not the second and fourth.
    expect(milestones(await board(ada))).toEqual(['Ada:Next:ring', 'Ada:B4:rings', 'Ada:B2:ring', 'Ada:B0:ring']);
    expect((await call('PUT', `/${ids[1] ?? ''}/reactions/ring`, ada, { emoji: '🎉' })).statusCode).toBe(404);

    // Reactions and comments work on a milestone while it exists.
    const fifth = ids[4] ?? '';
    expect((await call('PUT', `/${fifth}/reactions/rings`, ada, { emoji: '🎉' })).statusCode).toBe(200);
    expect((await call('PUT', `/${ids[0] ?? ''}/reactions/rings`, ada, { emoji: '🎉' })).statusCode).toBe(404);
    // No comments on milestones (owner's decision).
    expect((await call('POST', `/${fifth}/comments/rings`, ada, { body: 'Yay' })).statusCode).toBe(400);
    expect((await call('GET', `/${fifth}/comments/rings`, ada)).statusCode).toBe(400);
    await database.pool.query(`UPDATE books SET ring = 'asia' WHERE id = $1`, [fifth]);
    expect(milestones(await board(ada))).toEqual(['Ada:Next:ring', 'Ada:B2:ring', 'Ada:B0:ring']);
    expect((await call('PUT', `/${fifth}/reactions/rings`, ada, { emoji: '🎉' })).statusCode).toBe(404);
  });
});

describe('FR-BOARD-010: Activity filters: All, Finished, Started, Mentions me', () => {
  const post = (user: string, bookId: string, kind: string, body: string) =>
    app.inject({ method: 'POST', url: `/api/books/${bookId}/comments/${kind}`, headers: { ...sameOrigin, 'x-test-user': user }, payload: { body } });

  it('shows only finishes or only starts, combined with the group', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const cleo = await person('Cleo');
    const groupId = await group(ada, ben);
    await group(ada, cleo);
    await book(ada, 'Done', '2027-01-05T10:00:00Z', '2027-02-01T10:00:00Z');
    await book(ben, 'Begun', '2027-03-01T10:00:00Z');
    await book(cleo, 'Elsewhere', '2027-03-02T10:00:00Z', '2027-03-03T10:00:00Z');
    expect(lines(await board(ada, `?group=${groupId}&show=finished`))).toEqual(['Ada:Done:finished']);
    expect(lines(await board(ada, `?group=${groupId}&show=started`))).toEqual(['Ben:Begun:started', 'Ada:Done:started']);
    expect(lines(await board(ada, '?show=finished'))).toEqual(['Cleo:Elsewhere:finished', 'Ada:Done:finished']);
    expect(lines(await board(ada, `?group=${groupId}&show=all`))).toEqual(['Ben:Begun:started', 'Ada:Done:ring', 'Ada:Done:finished', 'Ada:Done:started']);
  });

  it('"Mentions me" shows entries whose comments mention the viewer, not deleted ones or look-alikes', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const groupId = await group(ada, ben);
    const mentioned = await book(ben, 'Mentioned', '2027-03-01T10:00:00Z');
    const plain = await book(ben, 'Plain', '2027-03-02T10:00:00Z');
    const gone = await book(ben, 'Gone', '2027-03-03T10:00:00Z');
    expect((await post(ben, mentioned, 'started', `What do you think, <@${ada}>?`)).statusCode).toBe(201);
    await post(ben, plain, 'started', 'Just @Ada as text');
    const deleted = (await post(ben, gone, 'started', `Hi <@${ada}>`)).json<{ id: string }>().id;
    await app.inject({ method: 'DELETE', url: `/api/books/comments/${deleted}`, headers: { ...sameOrigin, 'x-test-user': ben } });
    expect(lines(await board(ada, `?group=${groupId}&show=mentions`))).toEqual(['Ben:Mentioned:started']);
    // Someone else's mentions are not the viewer's.
    expect(lines(await board(ben, `?group=${groupId}&show=mentions`))).toEqual([]);
  });

  it('pages through a filter and refuses an unknown one', async () => {
    const ada = await person('Ada');
    for (let i = 0; i < 25; i++) await book(ada, `B${String(i)}`, `2027-04-${String(i + 1).padStart(2, '0')}T10:00:00Z`, `2027-05-${String(i + 1).padStart(2, '0')}T10:00:00Z`, 'europe');
    const first = await board(ada, '?show=finished');
    expect(first.events).toHaveLength(20);
    expect(first.next).not.toBeNull();
    const second = await board(ada, `?show=finished&after=${encodeURIComponent(first.next ?? '')}`);
    expect(second.events.map((e) => e.kind)).toEqual(['finished', 'finished', 'finished', 'finished', 'finished']);
    expect(second.next).toBeNull();
    expect((await call('GET', '/board?show=everything', ada)).statusCode).toBe(400);
  });
});
