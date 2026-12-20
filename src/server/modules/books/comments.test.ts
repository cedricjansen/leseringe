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
import { addMembership, createGroup, setMemberRole } from '../groups/index.ts';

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
interface Thread {
  comments: {
    id: string;
    user: { displayName: string };
    body: string;
    edited: boolean;
    deleted: boolean;
    answers: { user: { displayName: string }; excerpt: string } | null;
    reactions: { emoji: string; count: number; mine: boolean }[];
    canEdit: boolean;
    canDelete: boolean;
  }[];
}
const as = (user: string) => ({ ...sameOrigin, 'x-test-user': user });
const threadFor = async (user: string, bookId: string, kind = 'finished') =>
  app.inject({ method: 'GET', url: `/api/books/${bookId}/comments/${kind}`, headers: as(user) });
const comment = async (user: string, bookId: string, body: string, answers?: string, kind = 'finished') =>
  app.inject({ method: 'POST', url: `/api/books/${bookId}/comments/${kind}`, headers: as(user), payload: { body, ...(answers ? { answers } : {}) } });
const texts = (answer: { json: <T>() => T }) => answer.json<Thread>().comments.map((c) => `${c.user.displayName}: ${c.deleted ? '(deleted)' : c.body}`);

describe('FR-COMMENT-001, FR-COMMENT-002: comments on an entry', () => {
  it('group members comment and reply; a reply names what it answers; text is cleaned, links stay text', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Pachinko', null, 5);
    const first = await comment(ada, book, 'Loved it?\n\nhttps://example.com ‮tricky');
    expect(first.statusCode).toBe(201);
    const firstId = first.json<{ id: string }>().id;
    expect((await comment(ben, book, 'Very much!', firstId)).statusCode).toBe(201);
    const answer = await threadFor(ada, book);
    const thread = answer.json<Thread>().comments;
    expect(thread.map((c) => c.body)).toEqual(['Loved it?\n\nhttps://example.com tricky', 'Very much!']);
    expect(thread[1]?.answers).toEqual({ id: firstId, user: { id: ada, displayName: 'Ada' }, excerpt: 'Loved it? https://example.com tricky' });
    expect(thread[0]?.canEdit).toBe(true);
    expect(thread[1]?.canEdit).toBe(false);
  });

  it('NFR-SEC-004: at most 1000 characters, and not empty', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Long', null, 5);
    expect((await comment(ada, book, 'x'.repeat(1001))).statusCode).toBe(400);
    expect((await comment(ada, book, '   ')).statusCode).toBe(400);
    expect((await comment(ada, book, 'x'.repeat(1000))).statusCode).toBe(201);
  });

  it('FR-GROUP-003: strangers cannot comment or read; comments by people outside the viewer\'s groups are hidden, replies to them lose the quote', async () => {
    const [ada, ben, cleo, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Stranger')];
    await group(ada, ben);
    await group(ben, cleo);
    const book = await read(ben, 'Shared', null, 5);
    const cleos = (await comment(cleo, book, 'Cleo was here')).json<{ id: string }>().id;
    await comment(ben, book, 'Thanks Cleo', cleos);
    expect(texts(await threadFor(ada, book))).toEqual(['Ben: Thanks Cleo']);
    expect((await threadFor(ada, book)).json<Thread>().comments[0]?.answers).toBeNull();
    expect(texts(await threadFor(cleo, book))).toEqual(['Cleo: Cleo was here', 'Ben: Thanks Cleo']);
    // Ada may not answer a comment she cannot see.
    expect((await comment(ada, book, 'Hi', cleos)).statusCode).toBe(404);
    expect((await threadFor(stranger, book)).statusCode).toBe(404);
    expect((await comment(stranger, book, 'Hi')).statusCode).toBe(404);
    // The board counts only what the viewer may see.
    const board = await app.inject({ method: 'GET', url: '/api/books/board', headers: as(ada) });
    const entry = board.json<{ events: { id: string; comments: number }[] }>().events.find((e) => e.id === `${book}-finished`);
    expect(entry?.comments).toBe(1);
  });

  it('only on entries that exist: a book not finished has no finish to comment on', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Reading', null, null, false);
    expect((await comment(ada, book, 'Hi')).statusCode).toBe(404);
    expect((await comment(ada, book, 'Hi', undefined, 'started')).statusCode).toBe(201);
  });
});

describe('FR-COMMENT-004: edit and delete', () => {
  it('authors edit (marked edited) and delete their own; others may not', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Edits', null, 5);
    const id = (await comment(ada, book, 'Typo')).json<{ id: string }>().id;
    const edit = (user: string, body: string) => app.inject({ method: 'PUT', url: `/api/books/comments/${id}`, headers: as(user), payload: { body } });
    expect((await edit(ben, 'Hijack')).statusCode).toBe(403);
    expect((await edit(ada, 'Fixed')).statusCode).toBe(200);
    const thread = (await threadFor(ben, book)).json<Thread>().comments;
    expect(thread[0]).toMatchObject({ body: 'Fixed', edited: true, canDelete: false });
    expect((await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(ben) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(ada) })).statusCode).toBe(200);
    expect(texts(await threadFor(ben, book))).toEqual([]);
  });

  it('a deleted comment with replies leaves "Comment deleted" without its text', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Replies', null, 5);
    const id = (await comment(ada, book, 'Secret words')).json<{ id: string }>().id;
    await comment(ben, book, 'Answer', id);
    await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(ada) });
    const thread = (await threadFor(ben, book)).json<Thread>().comments;
    expect(texts(await threadFor(ben, book))).toEqual(['Ada: (deleted)', 'Ben: Answer']);
    expect(JSON.stringify(thread)).not.toContain('Secret words');
    expect(thread[1]?.answers).toBeNull();
    const { rows } = await database.pool.query<{ body: string }>('SELECT body FROM comments WHERE id = $1', [id]);
    expect(rows[0]?.body).toBe('');
  });

  it('a group admin deletes comments of people in their group on entries of people in their group', async () => {
    const [admin, ben, cleo] = [await person('Admin'), await person('Ben'), await person('Cleo')];
    await group(admin, ben, cleo);
    const book = await read(ben, 'Moderated', null, 5);
    const id = (await comment(cleo, book, 'Rude')).json<{ id: string }>().id;
    expect((await threadFor(admin, book)).json<Thread>().comments[0]?.canDelete).toBe(true);
    expect((await threadFor(ben, book)).json<Thread>().comments[0]?.canDelete).toBe(false);
    expect((await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(ben) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(admin) })).statusCode).toBe(200);
  });

  it('an admin of another group of the author has no say here', async () => {
    const [ada, ben, cleo] = [await person('Ada'), await person('Ben'), await person('Cleo')];
    const ours = await group(ada, ben, cleo);
    await setMemberRole(database.pool, ours, ben, 'member');
    await group(cleo, ada);
    const book = await read(ben, 'Elsewhere', null, 5);
    // Cleo is admin of a group with Ada, but Ben (the entry's owner) is not in it.
    const id = (await comment(ada, book, 'Mine')).json<{ id: string }>().id;
    expect((await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}`, headers: as(cleo) })).statusCode).toBe(403);
  });
});

describe('FR-COMMENT-006: reactions on comments', () => {
  it('any single emoji; tapping one\'s own again takes it back', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Reacted', null, 5);
    const id = (await comment(ada, book, 'Nice')).json<{ id: string }>().id;
    const react = (emoji: string) => app.inject({ method: 'PUT', url: `/api/books/comments/${id}/reactions`, headers: as(ben), payload: { emoji } });
    expect((await react('ab')).statusCode).toBe(400);
    const added = await react('🔥');
    expect(added.json<{ reactions: unknown[] }>().reactions).toEqual([{ emoji: '🔥', count: 1, mine: true, people: [{ id: ben, displayName: 'Ben' }] }]);
    const removed = await app.inject({ method: 'DELETE', url: `/api/books/comments/${id}/reactions?emoji=${encodeURIComponent('🔥')}`, headers: as(ben) });
    expect(removed.json<{ reactions: unknown[] }>().reactions).toEqual([]);
  });
});

describe('FR-COMMENT-003: the book page gathers the threads', () => {
  it('names each reader\'s entries with their comment counts', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    await group(ada, ben);
    const book = await read(ben, 'Gathered', null, 5);
    await comment(ada, book, 'One');
    await comment(ada, book, 'Two', undefined, 'started');
    const page = await app.inject({ method: 'GET', url: `/api/books/${book}/page`, headers: as(ada) });
    expect(page.json<{ page: { readers: { comments: unknown }[] } }>().page.readers[0]?.comments).toEqual({ started: 1, finished: 1 });
  });
});

describe('FR-COMMENT-008: @mentions', () => {
  type Mentioned = { comments: { body: string; mentions: { id: string; displayName: string }[]; answers: { excerpt: string } | null }[] };
  const peopleFor = async (user: string, bookId: string) =>
    app.inject({ method: 'GET', url: `/api/books/${bookId}/comments/finished/people`, headers: as(user) });

  it('offers only people who can see the entry and the comment, not the writer', async () => {
    const [ada, ben, cleo, dora, stranger] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Dora'), await person('Stranger')];
    await group(ada, ben, cleo);
    // Dora shares a group with Ben (the owner) but not with Ada (the writer).
    await group(ben, dora);
    const book = await read(ben, 'Mentioned', null, 5);
    const offered = (await peopleFor(ada, book)).json<{ people: { displayName: string }[] }>().people.map((p) => p.displayName);
    expect(offered).toEqual(['Ben', 'Cleo']);
    expect((await peopleFor(stranger, book)).statusCode).toBe(404);
  });

  it('stored by user ID, shown with today\'s name; text that merely looks like a mention is not one', async () => {
    const [ada, ben, cleo, dora] = [await person('Ada'), await person('Ben'), await person('Cleo'), await person('Dora')];
    await group(ada, ben, cleo);
    await group(ben, dora);
    const book = await read(ben, 'Tokens', null, 5);
    const made = await comment(ada, book, `Ask <@${cleo}> and <@${dora}>, also @Ben`);
    expect(made.statusCode).toBe(201);
    let shown = (await threadFor(ada, book)).json<Mentioned>().comments[0];
    // Dora may not be mentioned by Ada (she cannot see Ada's comment); "@Ben" is plain text.
    expect(shown?.mentions).toEqual([{ id: cleo, displayName: 'Cleo' }]);
    await database.pool.query(`UPDATE users SET display_name = 'Cleo M.' WHERE id = $1`, [cleo]);
    shown = (await threadFor(ada, book)).json<Mentioned>().comments[0];
    expect(shown?.mentions).toEqual([{ id: cleo, displayName: 'Cleo M.' }]);
    const { rows } = await database.pool.query(`SELECT user_id FROM comment_mentions`);
    expect(rows.map((r: { user_id: string }) => r.user_id)).toContain(cleo);
    expect(rows.map((r: { user_id: string }) => r.user_id)).not.toContain(dora);
  });

  it('an edit changes the mentions; a reply\'s quote names the mentioned', async () => {
    const [ada, ben, cleo] = [await person('Ada'), await person('Ben'), await person('Cleo')];
    await group(ada, ben, cleo);
    const book = await read(ben, 'Edited', null, 5);
    const id = (await comment(ada, book, `Hi <@${cleo}>`)).json<{ id: string }>().id;
    await comment(ben, book, 'Sure', id);
    const quoted = (await threadFor(ben, book)).json<Mentioned>().comments[1];
    expect(quoted?.answers?.excerpt).toBe('Hi @Cleo');
    await app.inject({ method: 'PUT', url: `/api/books/comments/${id}`, headers: as(ada), payload: { body: `Hi <@${ben}>` } });
    const edited = (await threadFor(ada, book)).json<Mentioned>().comments[0];
    expect(edited?.mentions).toEqual([{ id: ben, displayName: 'Ben' }]);
  });
});
