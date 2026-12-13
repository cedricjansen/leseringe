import { describe, expect, it } from 'vitest';
import { borderBounds, clusterSlices, hash, insideBorder, pinFeatures, pinPosition, placeOf, RING_CENTRES, tintRings, type Border, type MapPin } from './pins.ts';

const near = ([lon, lat]: readonly [number, number], [x, y]: readonly [number, number]) => Math.hypot(lon - x, lat - y);

describe('FR-MAP-002, FR-MAP-005: each book has a pin in its country, else in its continent', () => {
  it('puts a book in its country, a little apart from others there, always at the same place', () => {
    const a = pinPosition({ id: 'book-a', ring: 'europe', country: 'DE' });
    const b = pinPosition({ id: 'book-b', ring: 'europe', country: 'DE' });
    expect(near(a, [10.45, 51.1])).toBeLessThan(1);
    expect(near(a, b)).toBeGreaterThan(0);
    expect(pinPosition({ id: 'book-a', ring: 'europe', country: 'DE' })).toEqual(a);
  });
  it('without a country, in the middle of the ring\'s continent', () => {
    expect(near(pinPosition({ id: 'x', ring: 'oceania', country: null }), RING_CENTRES.oceania)).toBeLessThan(0.7);
  });
  it('in the part of a two-continent country that belongs to the book\'s ring', () => {
    const moscow = pinPosition({ id: 'x', ring: 'europe', country: 'RU' });
    const siberia = pinPosition({ id: 'x', ring: 'asia', country: 'RU' });
    expect(moscow[0]).toBeLessThan(45);
    expect(siberia[0]).toBeGreaterThan(80);
  });
  it('marks finished books, so their pins are filled', () => {
    const pin = (status: 'started' | 'finished'): MapPin => ({
      user: { id: 'u', displayName: 'Ada' },
      book: { id: `b-${status}`, title: 'T', author: null, coverUrl: null, ring: 'asia', country: 'JP', status, startedAt: '2027-01-01', finishedAt: null },
      pin: null,
    });
    expect(pinFeatures([pin('started'), pin('finished')]).features.map((f) => f.properties.done)).toEqual([0, 1]);
    expect(hash('b-started')).toBe(hash('b-started'));
  });
});

describe('FR-MAP-001: continents tinted in ring colours', () => {
  it('tints each country in its ring; two-ring countries in the first, Kazakhstan in Asia', () => {
    const tint = tintRings({ europe: ['DE', 'RU', 'KZ'], asia: ['JP', 'RU', 'KZ'], africa: ['NG'], oceania: ['AU'], americas: ['BR'] });
    expect(tint).toEqual({ DE: 'europe', RU: 'europe', KZ: 'asia', JP: 'asia', NG: 'africa', AU: 'oceania', BR: 'americas' });
  });
});

describe('FR-MAP-004: a cluster shows its rings\' colours', () => {
  it('slices the circle by how many books each ring has, in ring order', () => {
    expect(clusterSlices({ asia: 1, europe: 3 })).toEqual([
      { ring: 'europe', start: 0, length: 0.75 },
      { ring: 'asia', start: 0.75, length: 0.25 },
    ]);
    expect(clusterSlices({})).toEqual([]);
  });
});

describe('FR-MAP-006: a moved pin stays inside its country', () => {
  // A square country with a square lake, and an island.
  const border: Border = [
    [
      [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
      [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
    ],
    [[[20, 20], [22, 20], [22, 22], [20, 20]]],
  ];
  it('knows inside from outside, lakes and islands included', () => {
    expect(insideBorder(border, [2, 2])).toBe(true);
    expect(insideBorder(border, [5, 5])).toBe(false);
    expect(insideBorder(border, [21.5, 20.5])).toBe(true);
    expect(insideBorder(border, [15, 5])).toBe(false);
    expect(borderBounds(border)).toEqual([[0, 0], [22, 22]]);
  });
  it('shows a pin where its reader put it, else at its automatic place', () => {
    const book = { id: 'b', ring: 'europe' as const, country: 'DE' };
    expect(placeOf({ book: book as MapPin['book'], pin: [13.4, 52.5] })).toEqual([13.4, 52.5]);
    expect(placeOf({ book: book as MapPin['book'], pin: null })).toEqual(pinPosition(book));
  });
});
