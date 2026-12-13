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
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, user: string, payload?: object) =>
  app.inject({ method, url: `/api/books${url}`, headers: { ...sameOrigin, 'x-test-user': user }, ...(payload ? { payload } : {}) });
async function group(admin: string, ...members: string[]) {
  const { group: made } = await createGroup(database.pool, { name: 'Readers', visibility: 'private', creatorId: admin });
  for (const member of members) await addMembership(database.pool, { groupId: made.id, userId: member, joinedVia: 'link' });
  return made.id;
}
async function book(user: string, finished = false) {
  const { rows } = await database.pool.query<{ id: string }>(
    `INSERT INTO books (user_id, title, ring, status, started_at, finished_at)
     VALUES ($1, 'Dune', 'asia', $2, now() - interval '1 day', $3) RETURNING id`,
    [user, finished ? 'finished' : 'started', finished ? new Date() : null],
  );
  return rows[0]?.id ?? '';
}
interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
  people: { id: string; displayName: string }[];
}
const react = (user: string, bookId: string, kind: string, emoji: string) => call('PUT', `/${bookId}/reactions/${kind}`, user, { emoji });
const unreact = (user: string, bookId: string, kind: string, emoji: string) =>
  call('DELETE', `/${bookId}/reactions/${kind}?emoji=${encodeURIComponent(emoji)}`, user);
async function boardReactions(user: string, bookId: string, kind: string, query = '') {
  const result = await call('GET', `/board${query}`, user);
  const entry = result.json<{ events: { id: string; reactions: Reaction[] }[] }>().events.find((e) => e.id === `${bookId}-${kind}`);
  return entry?.reactions;
}
const summary = (reactions: Reaction[] | undefined) =>
  (reactions ?? []).map((r) => `${r.emoji}${String(r.count)}${r.mine ? '*' : ''}:${r.people.map((p) => p.displayName).join(',')}`);

describe('FR-BOARD-002: react to entries; tapping one\'s own reaction removes it', () => {
  it('adds, counts and removes reactions, each change audited', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    await group(ada, ben);
    const bookId = await book(ada, true);

    const first = await react(ben, bookId, 'finished', '👏');
    expect(first.statusCode).toBe(200);
    expect(summary(first.json<{ reactions: Reaction[] }>().reactions)).toEqual(['👏1*:Ben']);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'books.react', actorId: ben, targetId: bookId, result: 'allowed' }));
    await react(ada, bookId, 'finished', '👏');
    await react(ada, bookId, 'finished', '🎉');
    // Adding the same one again changes nothing.
    await react(ada, bookId, 'finished', '🎉');
    expect(summary(await boardReactions(ada, bookId, 'finished'))).toEqual(['👏2*:Ben,Ada', '🎉1*:Ada']);
    expect(summary(await boardReactions(ben, bookId, 'finished'))).toEqual(['👏2*:Ben,Ada', '🎉1:Ada']);
    // The start is a separate entry.
    expect(await boardReactions(ada, bookId, 'started')).toEqual([]);

    const removed = await unreact(ada, bookId, 'finished', '🎉');
    expect(removed.statusCode).toBe(200);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'books.unreact', actorId: ada, targetId: bookId, result: 'allowed' }));
    // Only one's own reaction goes.
    await unreact(ada, bookId, 'finished', '👏');
    expect(summary(await boardReactions(ada, bookId, 'finished'))).toEqual(['👏1:Ben']);
  });

  it('keeps the start\'s reactions when a book is un-finished; the finish\'s go with it', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    await group(ada, ben);
    const bookId = await book(ada, true);
    await react(ben, bookId, 'started', '📚');
    await react(ben, bookId, 'finished', '👏');
    expect((await call('POST', `/${bookId}/unfinish`, ada, {})).statusCode).toBe(200);
    expect(summary(await boardReactions(ada, bookId, 'started'))).toEqual(['📚1:Ben']);
    // Finished again: a new entry, without the old reactions.
    expect((await call('POST', `/${bookId}/finish`, ada, {})).statusCode).toBe(200);
    expect(await boardReactions(ada, bookId, 'finished')).toEqual([]);
  });

  it('refuses entries that do not exist or belong to strangers, as "not found"', async () => {
    const ada = await person('Ada');
    const stranger = await person('Stranger');
    const started = await book(ada);
    expect((await react(stranger, started, 'started', '👏')).statusCode).toBe(404);
    expect((await unreact(stranger, started, 'started', '👏')).statusCode).toBe(404);
    // A started book has no finish entry yet.
    expect((await react(ada, started, 'finished', '👏')).statusCode).toBe(404);
    expect((await react(ada, '00000000-0000-4000-8000-000000000000', 'started', '👏')).statusCode).toBe(404);
    expect((await call('PUT', `/${started}/reactions/read`, ada, { emoji: '👏' })).statusCode).toBe(400);
    // Reacting to one's own entry is fine.
    expect((await react(ada, started, 'started', '👏')).statusCode).toBe(200);
  });

  it('limits how many different emojis one person puts on one entry', async () => {
    const ada = await person('Ada');
    const bookId = await book(ada);
    const many = ['😀', '😁', '😂', '🤣', '😃', '😄', '😅', '😆', '😉', '😊', '😋', '😎', '😍', '😘', '🥰', '😗', '😙', '🥲', '😚', '🙂'];
    for (const emoji of many) expect((await react(ada, bookId, 'started', emoji)).statusCode).toBe(200);
    expect((await react(ada, bookId, 'started', '🤗')).statusCode).toBe(409);
    // One already there may still be "added" again.
    expect((await react(ada, bookId, 'started', '😀')).statusCode).toBe(200);
  });

  it('goes when the book is deleted', async () => {
    const ada = await person('Ada');
    const bookId = await book(ada);
    await react(ada, bookId, 'started', '👏');
    expect((await call('DELETE', `/${bookId}`, ada)).statusCode).toBe(204);
    const { rows } = await database.pool.query('SELECT 1 FROM reactions WHERE book_id = $1', [bookId]);
    expect(rows).toHaveLength(0);
  });
});

describe('FR-BOARD-005: one emoji; text or two emojis are refused by the server', () => {
  it.each(['nice', '👏👏', '👏a', '', ' '])('refuses %j', async (emoji) => {
    const ada = await person('Ada');
    const bookId = await book(ada);
    expect((await react(ada, bookId, 'started', emoji)).statusCode).toBe(400);
    expect((await unreact(ada, bookId, 'started', emoji)).statusCode).toBe(400);
  });
  it('accepts flags, skin tones and joined emojis', async () => {
    const ada = await person('Ada');
    const bookId = await book(ada);
    for (const emoji of ['🇩🇪', '👍🏽', '👩‍💻', '1️⃣']) expect((await react(ada, bookId, 'started', emoji)).statusCode).toBe(200);
    expect((await boardReactions(ada, bookId, 'started'))?.map((r) => r.emoji)).toEqual(['🇩🇪', '👍🏽', '👩‍💻', '1️⃣']);
  });
});

describe('FR-BOARD-004: who reacted names and counts only people sharing a group with the viewer', () => {
  it('hides reactions of people the viewer shares no group with', async () => {
    const ada = await person('Ada');
    const ben = await person('Ben');
    const cleo = await person('Cleo');
    const withBen = await group(ada, ben);
    const withCleo = await group(ada, cleo);
    const bookId = await book(ada, true);
    await react(ben, bookId, 'finished', '👏');
    await react(cleo, bookId, 'finished', '👏');
    await react(cleo, bookId, 'finished', '🔥');

    expect(summary(await boardReactions(ada, bookId, 'finished'))).toEqual(['👏2:Ben,Cleo', '🔥1:Cleo']);
    // Cleo does not know Ben: his reaction is neither named nor counted.
    expect(summary(await boardReactions(cleo, bookId, 'finished'))).toEqual(['👏1*:Cleo', '🔥1*:Cleo']);
    expect(summary(await boardReactions(ben, bookId, 'finished'))).toEqual(['👏1*:Ben']);
    // Ada's view of one group still shows everyone she shares any group with.
    expect(summary(await boardReactions(ada, bookId, 'finished', `?group=${withCleo}`))).toEqual(['👏2:Ben,Cleo', '🔥1:Cleo']);
    // The answer to a reaction follows the same rule.
    const answer = await react(ben, bookId, 'finished', '🔥');
    expect(summary(answer.json<{ reactions: Reaction[] }>().reactions)).toEqual(['👏1*:Ben', '🔥1*:Ben']);
    expect(withBen).toBeTruthy();
  });
});
