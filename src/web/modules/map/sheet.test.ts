import { describe, expect, it } from 'vitest';
import type { MapPin } from './pins.ts';
import { canSplit, personCards, pinBounds, sheetPlace } from './sheet.ts';

const pin = (id: string, user: string, more: Partial<MapPin['book']> = {}, at: [number, number] | null = null): MapPin => ({
  user: { id: user, displayName: user.toUpperCase() },
  book: { id, title: id, author: null, coverUrl: null, ring: 'europe', country: 'DE', status: 'started', startedAt: '2026-01-01T00:00:00Z', finishedAt: null, ...more },
  pin: at,
});

describe('FR-MAP-007: one card per person in the cluster sheet', () => {
  it('groups by person, most books first, newest book first, with counts', () => {
    const cards = personCards([
      pin('a1', 'ada', { startedAt: '2026-03-01T00:00:00Z' }),
      pin('b1', 'ben', { status: 'finished', finishedAt: '2026-05-01T00:00:00Z' }),
      pin('b2', 'ben', { startedAt: '2026-06-01T00:00:00Z' }),
    ]);
    expect(cards.map((card) => card.user.id)).toEqual(['ben', 'ada']);
    expect(cards[0]?.books.map((p) => p.book.id)).toEqual(['b2', 'b1']);
    expect(cards[0]).toMatchObject({ finished: 1, reading: 1 });
  });
  it('with as many books each, whoever read there most recently comes first', () => {
    const cards = personCards([pin('a1', 'ada', { startedAt: '2026-01-01T00:00:00Z' }), pin('c1', 'cy', { startedAt: '2026-02-01T00:00:00Z' })]);
    expect(cards.map((card) => card.user.id)).toEqual(['cy', 'ada']);
  });
  it('names one country, else one continent, else nothing', () => {
    expect(sheetPlace([pin('a', 'ada'), pin('b', 'ben')])).toEqual({ country: 'DE' });
    expect(sheetPlace([pin('a', 'ada'), pin('b', 'ben', { country: 'FR' })])).toEqual({ ring: 'europe' });
    expect(sheetPlace([pin('a', 'ada', { country: null }), pin('b', 'ben', { country: null })])).toEqual({ ring: 'europe' });
    expect(sheetPlace([pin('a', 'ada'), pin('b', 'ben', { country: 'NG', ring: 'africa' })])).toBeNull();
  });
});

describe('FR-MAP-008: "Zoom in here" while the cluster can still split', () => {
  it('splits when the pins stand at different places, not when all stand at one', () => {
    expect(canSplit([pin('a', 'ada', {}, [10, 50]), pin('b', 'ben', {}, [11, 51])])).toBe(true);
    expect(canSplit([pin('a', 'ada', {}, [10, 50]), pin('b', 'ben', {}, [10, 50])])).toBe(false);
  });
  it('zooms to the pins\' bounds', () => {
    expect(pinBounds([pin('a', 'ada', {}, [10, 50]), pin('b', 'ben', {}, [12, 48])])).toEqual([
      [10, 48],
      [12, 50],
    ]);
  });
});
