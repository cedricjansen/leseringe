import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import type { OutboundRequest } from '../../core/net/outbound.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';

/** NFR-SEC-019: the tests never reach the internet; each records what would have been asked. */
const asked: { url: string; options: OutboundRequest }[] = [];
let answer: (url: string) => { contentType: string; body: Buffer } = () => {
  throw new Error('offline');
};
vi.mock('../../core/net/outbound.ts', async (original) => ({
  ...(await original<typeof import('../../core/net/outbound.ts')>()),
  fetchAllowed: async (url: string, options: OutboundRequest) => {
    asked.push({ url, options });
    return answer(url);
  },
}));

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  books: { enabled: true }', registry),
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
beforeEach(() => {
  asked.length = 0;
  answer = () => {
    throw new Error('offline');
  };
});

const person = async () => (await createUser(database.pool, { displayName: 'Reader' })).id;
const call = (method: 'GET' | 'POST', url: string, user: string | null, payload?: object) =>
  app.inject({ method, url: `/api/books${url}`, headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) }, ...(payload ? { payload } : {}) });
const json = (body: unknown) => ({ contentType: 'application/json', body: Buffer.from(JSON.stringify(body)) });

const OPEN_LIBRARY = { docs: [{ title: 'Der Schwarm', author_name: ['Frank Schätzing'], cover_i: 1011136, first_publish_year: 2004 }, { title: '\u{202E}Evil', cover_i: 'x' }] };
const GOOGLE = { items: [{ id: 'AbCdEf123', volumeInfo: { title: 'The Swarm', authors: ['Frank Schätzing'], publishedDate: '2006-02', imageLinks: { thumbnail: 'http://books.google.com/x' } } }] };

describe('FR-BOOK-002, FR-BOOK-011: search free book libraries', () => {
  it('asks Open Library and Google Books together and prefills title, author and an allowed cover', async () => {
    const me = await person();
    answer = () => json(OPEN_LIBRARY);
    const response = await call('GET', '/search?q=Der%20Schwarm', me);
    expect(response.json()).toEqual({
      failed: false,
      results: [
        { title: 'Der Schwarm', author: 'Frank Schätzing', coverUrl: 'https://covers.openlibrary.org/b/id/1011136-M.jpg', year: 2004, isbn: null, source: 'openlibrary' },
        { title: 'Evil', author: null, coverUrl: null, year: null, isbn: null, source: 'openlibrary' },
      ],
    });
    expect(asked.map((a) => new URL(a.url).hostname).sort()).toEqual(['openlibrary.org', 'www.googleapis.com']);
    expect(asked[0]?.url).toContain('q=Der%20Schwarm');
  });

  it('answers the same search again from memory, ignoring case and spaces', async () => {
    const me = await person();
    answer = () => json(OPEN_LIBRARY);
    await call('GET', '/search?q=Kafka%20am%20Strand', me);
    const again = await call('GET', '/search?q=%20kafka%20%20AM%20strand', me);
    expect(again.json<{ results: unknown[] }>().results).toHaveLength(2);
    // Each service was asked once, for the first search only.
    expect(asked).toHaveLength(2);
  });

  it('one failing service does not stop the other; says when both fail so the custom entry is offered', async () => {
    const me = await person();
    answer = (url) => {
      if (url.startsWith('https://openlibrary.org/')) throw new Error('down');
      return json(GOOGLE);
    };
    const fallback = (await call('GET', '/search?q=Swarm', me)).json<{ results: { coverUrl: string; source: string }[] }>();
    expect(fallback.results[0]).toMatchObject({
      source: 'googlebooks',
      coverUrl: 'https://books.google.com/books/content?id=AbCdEf123&printsec=frontcover&img=1&zoom=1&source=gbs_api',
    });
    answer = () => {
      throw new Error('down');
    };
    expect((await call('GET', '/search?q=Swarm%20two', me)).json()).toEqual({ results: [], failed: true });
    // A failure is not kept: the next try asks again.
    expect((await call('GET', '/search?q=Swarm%20two', me)).json()).toEqual({ results: [], failed: true });
    expect(asked.filter((a) => a.url.includes('Swarm%20two'))).toHaveLength(4);
  });

  it('only for signed-in users, and only with a sensible query', async () => {
    expect((await call('GET', '/search?q=Schwarm', null)).statusCode).toBe(401);
    const me = await person();
    expect((await call('GET', '/search?q=x', me)).statusCode).toBe(400);
    expect((await call('GET', '/search?q=ab&other=1', me)).statusCode).toBe(400);
    expect(asked).toHaveLength(0);
  });
});

describe('NFR-SEC-011, NFR-SEC-019: covers only from the allowed services, through the app', () => {
  it('passes on an allowed cover, and refuses any other address without asking it', async () => {
    const me = await person();
    answer = () => ({ contentType: 'image/jpeg', body: Buffer.from([0xff, 0xd8, 0xff]) });
    const src = encodeURIComponent('https://covers.openlibrary.org/b/id/42-M.jpg');
    const cover = await call('GET', `/cover?src=${src}`, me);
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/jpeg');
    expect(asked[0]?.options.allowHosts).toContain('covers.openlibrary.org');
    // Kept in memory: the service is asked once.
    await call('GET', `/cover?src=${src}`, me);
    expect(asked).toHaveLength(1);

    for (const bad of ['http://169.254.169.254/latest', 'https://evil.example/b/id/1-M.jpg', 'https://covers.openlibrary.org/b/id/1-M.jpg?x=1', 'https://covers.openlibrary.org.evil.example/b/id/1-M.jpg']) {
      expect((await call('GET', `/cover?src=${encodeURIComponent(bad)}`, me)).statusCode, bad).toBe(400);
    }
    expect(asked).toHaveLength(1);
  });
});

describe('FR-BOOK-001, FR-BOOK-003, FR-RING-001, FR-MAP-005: starting a book', () => {
  it('needs only a title and a ring; any ring will do', async () => {
    const me = await person();
    for (const ring of ['europe', 'asia', 'africa', 'oceania', 'americas']) {
      const response = await call('POST', '/', me, { title: `Book for ${ring}`, ring });
      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({ book: { ring, author: null, coverUrl: null, country: null, status: 'started' } });
    }
  });

  it('keeps author, cover and a country within the ring, cleaned and limited (NFR-SEC-004)', async () => {
    const me = await person();
    const book = { title: ' Der\u{202E} Schwarm ', author: 'Frank Schätzing', coverUrl: 'https://covers.openlibrary.org/b/id/1011136-M.jpg', ring: 'europe', country: 'DE' };
    expect((await call('POST', '/', me, book)).json()).toMatchObject({ book: { title: 'Der Schwarm', author: 'Frank Schätzing', country: 'DE' } });
    expect((await call('POST', '/', me, { ...book, country: 'JP' })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { ...book, coverUrl: 'https://evil.example/x.jpg' })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { ...book, title: 'x'.repeat(201) })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { ...book, author: 'x'.repeat(101) })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { ...book, title: '  ' })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { ...book, ring: 'antarctica' })).statusCode).toBe(400);
    expect((await call('POST', '/', null, book)).statusCode).toBe(401);
  });

  it('FR-BOOK-005, FR-BOOK-007: several books at once, the reader\'s own, newest first', async () => {
    const me = await person();
    const other = await person();
    await call('POST', '/', me, { title: 'First', ring: 'asia' });
    await call('POST', '/', me, { title: 'Second', ring: 'africa' });
    await call('POST', '/', other, { title: 'Not mine', ring: 'asia' });
    const mine = (await call('GET', '/mine', me)).json<{ books: { title: string; status: string }[] }>().books;
    expect(mine.map((b) => b.title)).toEqual(['Second', 'First']);
    expect(mine.every((b) => b.status === 'started')).toBe(true);
    // The books belong to the reader: no group is involved at all.
    const { rows } = await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'books' AND column_name LIKE '%group%'");
    expect(rows).toEqual([]);
  });

  it('offers the countries of each ring', async () => {
    const regions = (await call('GET', '/regions', await person())).json<{ rings: string[]; countries: Record<string, string[]> }>();
    expect(regions.rings).toEqual(['europe', 'asia', 'africa', 'oceania', 'americas']);
    expect(regions.countries['oceania']).toContain('NZ');
    expect(regions.countries['americas']).toContain('BR');
  });
});
