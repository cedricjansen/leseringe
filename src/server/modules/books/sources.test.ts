import { describe, expect, it } from 'vitest';
import { headersFor, type OutboundRequest } from '../../core/net/outbound.ts';
import { fetchWithKey, mergeResults, readQuery, searchBooks, type Fetch, type Found } from './sources.ts';

const json = (body: unknown) => ({ contentType: 'application/json', body: Buffer.from(JSON.stringify(body)) });
const OL = { docs: [{ title: 'Open Library book' }] };
const GB = { items: [{ id: 'AbCdEf123', volumeInfo: { title: 'Google book' } }] };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A pretend internet: each service answers after a delay, or fails. */
function services(ol: { ms: number; body?: unknown }, gb: { ms: number; body?: unknown }) {
  const asked: string[] = [];
  const urls: string[] = [];
  const fetch = async (url: string, _options: OutboundRequest) => {
    const which = url.startsWith('https://openlibrary.org/') ? ol : gb;
    urls.push(url);
    asked.push(new URL(url).hostname);
    await wait(which.ms);
    if (which.body === undefined) throw new Error('down');
    return json(which.body);
  };
  return { fetch, asked, urls };
}

describe('FR-BOOK-009, FR-BOOK-011: both services at once, merged without duplicates', () => {
  it('asks Open Library and Google Books together and merges their books, taking turns', async () => {
    const { fetch, asked } = services({ ms: 5, body: { docs: [{ title: 'A' }, { title: 'B' }] } }, { ms: 5, body: { items: [{ id: 'AbCdEf123', volumeInfo: { title: 'C' } }] } });
    const answer = await searchBooks('x y', fetch, 100);
    expect(asked.sort()).toEqual(['openlibrary.org', 'www.googleapis.com']);
    expect(answer.results.map((r) => r.title)).toEqual(['A', 'C', 'B']);
  });

  it('does not wait long for a slow service once the other found books', async () => {
    const started = Date.now();
    const answer = await searchBooks('x y', services({ ms: 1, body: OL }, { ms: 2000, body: GB }).fetch, 50);
    expect(answer.results.map((r) => r.title)).toEqual(['Open Library book']);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('one failing service does not stop the other; failed only when all fail', async () => {
    expect((await searchBooks('x y', services({ ms: 1 }, { ms: 1, body: GB }).fetch, 10)).results[0]?.title).toBe('Google book');
    expect(await searchBooks('x y', services({ ms: 1 }, { ms: 1 }).fetch, 10)).toEqual({ results: [], failed: true });
    expect(await searchBooks('x y', services({ ms: 1, body: { docs: [] } }, { ms: 1 }).fetch, 10)).toEqual({ results: [], failed: false, incomplete: true });
    // Both answered: the book is really not there.
    expect(await searchBooks('x y', services({ ms: 1, body: { docs: [] } }, { ms: 1, body: {} }).fetch, 10)).toEqual({ results: [], failed: false });
  });

  it('FR-BOOK-011, NFR-SEC-019: an own key goes to Google Books as a header, never to anyone else or into an address', async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const inner = (async (url: string, options: OutboundRequest) => {
      seen.push({ url, headers: headersFor(new URL(url), options) });
      return { contentType: 'application/json', body: Buffer.from('{}') };
    }) as unknown as Fetch;
    await searchBooks('x y', fetchWithKey(' the-key\n', inner), 10);
    expect(seen).toHaveLength(2);
    for (const { url, headers } of seen) {
      expect(url).not.toContain('the-key');
      expect(headers['x-goog-api-key']).toBe(url.startsWith('https://www.googleapis.com/') ? 'the-key' : undefined);
    }
    expect(fetchWithKey(undefined, inner)).toBe(inner);
  });

  it('counts a book once: the same ISBN, or the same title by the same first author; gaps are filled', () => {
    const book = (title: string, author: string | null, more: Partial<Found> = {}): Found => ({ title, author, coverUrl: null, year: null, isbn: null, source: 'openlibrary', ...more });
    const merged = mergeResults([
      [book('Der Schwarm', 'Frank Schätzing', { year: 2004 }), book('Momo', 'Michael Ende', { isbn: '9783522202109' })],
      [book('Der  Schwarm!', 'frank schatzing, Someone', { coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg', source: 'googlebooks' }), book('Momo (Taschenbuch)', 'M. Ende', { isbn: '9783522202109' }), book('Momo', 'Other Author')],
    ]);
    expect(merged.map((m) => `${m.title}|${m.author ?? ''}`)).toEqual(['Der Schwarm|Frank Schätzing', 'Momo|Michael Ende', 'Momo|Other Author']);
    expect(merged[0]).toMatchObject({ year: 2004, coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg' });
  });
});

describe('FR-BOOK-010: ISBN and DOI are recognised and looked up directly', () => {
  it('reads ISBN-10 and ISBN-13, with or without hyphens and spaces, and names a wrong check digit', () => {
    expect(readQuery('978-0-307-27108-2')).toEqual({ kind: 'isbn', isbn: '9780307271082' });
    expect(readQuery(' 9780307271082 ')).toEqual({ kind: 'isbn', isbn: '9780307271082' });
    expect(readQuery('0-306-40615-2')).toEqual({ kind: 'isbn', isbn: '0306406152' });
    expect(readQuery('3 499 23456 x')).toEqual(readQuery('349923456X'));
    expect(readQuery('9780307271083')).toEqual({ kind: 'badIsbn' });
    expect(readQuery('1984')).toEqual({ kind: 'text', text: '1984' });
  });

  it('reads a DOI, also as a link or with "doi:"', () => {
    expect(readQuery('10.1000/xyz123')).toEqual({ kind: 'doi', doi: '10.1000/xyz123' });
    expect(readQuery('https://doi.org/10.1007/978-3-030-12345-6')).toEqual({ kind: 'doi', doi: '10.1007/978-3-030-12345-6' });
    expect(readQuery('doi: 10.1093/OSO/9780198')).toEqual({ kind: 'doi', doi: '10.1093/oso/9780198' });
  });

  it('looks an ISBN up as an ISBN at both services; a wrong check digit asks nobody', async () => {
    const both = services({ ms: 1, body: OL }, { ms: 1, body: GB });
    await searchBooks('978-0-307-27108-2', both.fetch, 10);
    expect(both.urls.map((u) => new URL(u).searchParams.get('q'))).toEqual(['isbn:9780307271082', 'isbn:9780307271082']);
    const none = services({ ms: 1, body: OL }, { ms: 1, body: GB });
    expect(await searchBooks('9780307271083', none.fetch, 10)).toEqual({ results: [], failed: false });
    expect(none.urls).toEqual([]);
  });

  it('looks a DOI up at Crossref, with the cover from Open Library when the work has an ISBN', async () => {
    const urls: string[] = [];
    const fetch = async (url: string, _options: OutboundRequest) => {
      urls.push(url);
      if (url.startsWith('https://api.crossref.org/'))
        return json({ message: { title: ['A Book of Science'], author: [{ given: 'Ada', family: 'Lovelace' }, { name: 'The Society' }], issued: { 'date-parts': [[2019, 5]] }, ISBN: ['978-0-307-27108-2'] } });
      return json({ docs: [{ title: 'Other title', cover_i: 42, isbn: ['9780307271082'] }] });
    };
    const answer = await searchBooks('https://doi.org/10.1000/ABC/def', fetch, 10);
    expect(urls[0]).toBe('https://api.crossref.org/works/10.1000/abc/def');
    expect(answer).toEqual({
      failed: false,
      results: [{ title: 'A Book of Science', author: 'Ada Lovelace, The Society', year: 2019, isbn: '9780307271082', coverUrl: 'https://covers.openlibrary.org/b/id/42-M.jpg', source: 'crossref' }],
    });
  });
});
