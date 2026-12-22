import { describe, expect, it } from 'vitest';
import { byMonth, type BoardEvent } from './BoardScreen.tsx';
import { newestStarted } from './StatusBar.tsx';
import type { Book } from './types.ts';

const book = (id: string, status: Book['status'], startedAt: string): Book => ({
  id,
  title: id,
  author: null,
  coverUrl: null,
  ring: 'asia',
  country: null,
  status,
  startedAt,
  finishedAt: status === 'finished' ? startedAt : null,
  rating: null,
  review: null,
  season: null, pages: null,
});
const event = (id: string, at: string): BoardEvent => ({ id, kind: 'started', at, user: { id: 'u', displayName: 'U' }, book: book(id, 'started', at), reactions: [], comments: 0 });

describe('FR-BOARD-003: the timeline is grouped by month, in the reader\'s language', () => {
  it('starts a new month heading where the month changes', () => {
    const months = byMonth([event('a', '2027-03-10T12:00:00Z'), event('b', '2027-03-01T12:00:00Z'), event('c', '2027-02-27T12:00:00Z')], 'de');
    expect(months.map((m) => [m.month, m.events.map((e) => e.id)])).toEqual([
      ['März 2027', ['a', 'b']],
      ['Februar 2027', ['c']],
    ]);
    expect(byMonth([event('a', '2027-03-10T12:00:00Z')], 'en')[0]?.month).toBe('March 2027');
  });
});

describe('FR-STATUS-001, FR-BOOK-005: the status bar shows the newest book being read', () => {
  it('takes the book started last, ignoring finished ones', () => {
    const books = [book('old', 'started', '2027-01-01T10:00:00Z'), book('done', 'finished', '2027-05-01T10:00:00Z'), book('new', 'started', '2027-03-01T10:00:00Z')];
    expect(newestStarted(books)?.id).toBe('new');
    expect(newestStarted([book('done', 'finished', '2027-05-01T10:00:00Z')])).toBeNull();
  });
});
