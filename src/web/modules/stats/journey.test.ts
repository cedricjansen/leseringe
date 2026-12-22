import { describe, expect, it } from 'vitest';
import { distance, groupKilometres, journeyOf, pagesRead, stopOf, type SeasonBook } from './journey.ts';

let next = 0;
const book = (user: string, country: string | null, finishedAt: string, more: Partial<SeasonBook['book']> & { pin?: [number, number] } = {}): SeasonBook => {
  const { pin = null, ...rest } = more;
  return {
    user: { id: user, displayName: user },
    pin,
    book: { id: String(++next).padStart(3, '0'), title: 'Book', author: null, coverUrl: null, ring: 'europe', country, pages: 300, finishedAt, ...rest },
  };
};

describe('FR-STATS-004: kilometres', () => {
  it('measures the shortest way over the globe, also across the Pacific', () => {
    expect(distance([13.4, 52.52], [2.35, 48.86])).toBeCloseTo(877, -1);
    expect(distance([179, 0], [-179, 0])).toBeCloseTo(222, -1);
    expect(distance([5, 5], [5, 5])).toBe(0);
  });

  it('follows the group\u2019s one journey through everyone\u2019s books, in the order they were finished', () => {
    const books = [book('ada', 'FR', '2027-03-01'), book('ada', 'DE', '2027-01-01'), book('ada', 'PL', '2027-02-01'), book('ben', 'DE', '2027-01-05'), book('ben', 'JP', '2027-02-05', { ring: 'asia' })];
    const at = (i: number) => stopOf(books[i] as SeasonBook);
    expect(groupKilometres(books)).toBe(Math.round(distance(at(1), at(2)) + distance(at(2), at(4)) + distance(at(4), at(0))));
    expect(journeyOf(books, 'ada').map((b) => b.book.country)).toEqual(['DE', 'PL', 'FR']);
    // FR-STATS-003: the whole group as one journey.
    expect(journeyOf(books, null).map((b) => b.book.country)).toEqual(['DE', 'DE', 'PL', 'JP', 'FR']);
    expect(groupKilometres([])).toBe(0);
    // Two readers with one book each have travelled together (owner's report of 22 December 2026).
    expect(groupKilometres([book('ada', 'DE', '2027-01-01'), book('ben', 'JP', '2027-01-02', { ring: 'asia' })])).toBeGreaterThan(8000);
  });

  it('two books in one country add nothing, unless a pin was moved', () => {
    expect(groupKilometres([book('ada', 'DE', '2027-01-01'), book('ada', 'DE', '2027-02-01')])).toBe(0);
    expect(groupKilometres([book('ada', 'DE', '2027-01-01'), book('ada', 'DE', '2027-02-01', { pin: [13.4, 52.52] })])).toBeGreaterThan(100);
  });

  it('a book without a country counts from the middle of its continent', () => {
    expect(stopOf(book('ada', null, '2027-01-01', { ring: 'africa' }))).toEqual([20, 5]);
  });
});

describe('FR-STATS-002: pages', () => {
  it('adds up the known page counts and says from how many books; one book read by two counts twice', () => {
    const books = [book('ada', 'DE', '2027-01-01'), book('ben', 'DE', '2027-01-02'), book('ben', 'DE', '2027-01-03', { pages: null })];
    expect(pagesRead(books)).toEqual({ pages: 600, known: 2, books: 3 });
  });
});
