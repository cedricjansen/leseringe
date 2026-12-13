import { describe, expect, it } from 'vitest';
import type { OutboundRequest } from '../../core/net/outbound.ts';
import { searchBooks } from './sources.ts';

const json = (body: unknown) => ({ contentType: 'application/json', body: Buffer.from(JSON.stringify(body)) });
const OL = { docs: [{ title: 'Open Library book' }] };
const GB = { items: [{ id: 'AbCdEf123', volumeInfo: { title: 'Google book' } }] };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A pretend internet: each service answers after a delay, or fails. */
function services(ol: { ms: number; body?: unknown }, gb: { ms: number; body?: unknown }) {
  const asked: string[] = [];
  const fetch = async (url: string, _options: OutboundRequest) => {
    const which = url.startsWith('https://openlibrary.org/') ? ol : gb;
    asked.push(new URL(url).hostname);
    await wait(which.ms);
    if (which.body === undefined) throw new Error('down');
    return json(which.body);
  };
  return { fetch, asked };
}

describe('FR-BOOK-002: a quick answer from either service', () => {
  it('asks only Open Library when it answers in time', async () => {
    const { fetch, asked } = services({ ms: 5, body: OL }, { ms: 5, body: GB });
    expect((await searchBooks('x y', fetch, 100)).results[0]?.title).toBe('Open Library book');
    expect(asked).toEqual(['openlibrary.org']);
  });

  it('asks Google Books as well when Open Library is slow, and takes the first answer', async () => {
    const { fetch, asked } = services({ ms: 400, body: OL }, { ms: 5, body: GB });
    const started = Date.now();
    expect((await searchBooks('x y', fetch, 30)).results[0]?.title).toBe('Google book');
    expect(Date.now() - started).toBeLessThan(300);
    expect(asked).toEqual(['openlibrary.org', 'www.googleapis.com']);
  });

  it('asks Google Books at once when Open Library fails or finds nothing', async () => {
    for (const ol of [{ ms: 1 }, { ms: 1, body: { docs: [] } }]) {
      const { fetch } = services(ol, { ms: 1, body: GB });
      const started = Date.now();
      expect((await searchBooks('x y', fetch, 1000)).results[0]?.title).toBe('Google book');
      expect(Date.now() - started).toBeLessThan(500);
    }
  });

  it('fails only when both fail; nothing found is not a failure', async () => {
    expect(await searchBooks('x y', services({ ms: 1 }, { ms: 1 }).fetch, 10)).toEqual({ results: [], failed: true });
    expect(await searchBooks('x y', services({ ms: 1, body: { docs: [] } }, { ms: 1 }).fetch, 10)).toEqual({ results: [], failed: false });
    // The slower service still counts when the faster one found nothing.
    expect((await searchBooks('x y', services({ ms: 80, body: OL }, { ms: 1, body: {} }).fetch, 10)).results[0]?.title).toBe('Open Library book');
  });
});
