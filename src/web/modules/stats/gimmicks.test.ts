import { describe, expect, it } from 'vitest';
import en from './i18n/en.json';
import { distance, stopOf, type SeasonBook } from './journey.ts';
import { booklet, machine, spread, stampLines, stampsOf } from './passport.ts';
import { savedKilometres, shortestLength, shortestOrder, wayLength } from './shortest.ts';
import { BOOK_WIDTH, pickThing, ROOM, scene, THINGS, thingsNear } from './things.ts';
import { boardLine, CELLS, flap, flapsUntil, topCountries } from './topCountries.ts';

const read = (user: string, country: string | null, finishedAt: string, ring: SeasonBook['book']['ring'] = 'europe'): SeasonBook => ({
  user: { id: user, displayName: user },
  pin: null,
  book: { id: `${user}${finishedAt}`, title: 'Book', author: null, coverUrl: null, ring, country, pages: 300, finishedAt },
});
/** Repeatable "random" numbers. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const heights = Array.from({ length: 200 }, (_, i) => 2000 ** (i / 199));

describe('FR-STATS-012: kilometres saved by the shortest order', () => {
  const lengthOf = (stops: readonly (readonly [number, number])[]) => stops.slice(1).reduce((sum, stop, i) => sum + distance(stops[i] ?? stop, stop), 0);
  const orders = <T,>(list: readonly T[]): T[][] => (list.length < 2 ? [[...list]] : list.flatMap((first, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [first, ...rest])));

  it('finds the shortest of all orders', () => {
    const random = dice(7);
    for (let round = 0; round < 5; round++) {
      const stops = Array.from({ length: 6 }, (): [number, number] => [random() * 360 - 180, random() * 140 - 70]);
      expect(shortestLength(stops)).toBeCloseTo(Math.min(...orders(stops).map(lengthOf)), 3);
    }
  });

  it('finds the obvious way through many places, and quickly', () => {
    // A line along the equator, visited in a jumbled order.
    const line = Array.from({ length: 30 }, (_, i): [number, number] => [((i * 7) % 30) * 4, 0]);
    expect(shortestLength(line)).toBeCloseTo(distance([0, 0], [58, 0]) * 2, 3);
    const random = dice(3);
    const many = Array.from({ length: 60 }, (): [number, number] => [random() * 360 - 180, random() * 140 - 70]);
    expect(shortestLength(many)).toBeLessThan(lengthOf(many) / 2);
  });

  it('FR-STATS-015: names every stop once, those in one place together, and keeps the given order when none is shorter', () => {
    const random = dice(5);
    for (const count of [2, 5, 10, 11, 25]) {
      const stops = Array.from({ length: count }, (): [number, number] => [random() * 360 - 180, random() * 140 - 70]);
      const twice = [...stops, ...stops.slice(0, 2)];
      const order = shortestOrder(twice);
      expect([...order].sort((a, b) => a - b)).toEqual(twice.map((_, i) => i));
      expect(Math.abs(order.indexOf(0) - order.indexOf(count))).toBe(1);
      const sorted = order.flatMap((i) => (twice[i] ? [twice[i]] : []));
      expect(wayLength(sorted)).toBeLessThanOrEqual(wayLength(twice));
      expect(shortestOrder(sorted)).toEqual(sorted.map((_, i) => i));
    }
    expect(shortestOrder([])).toEqual([]);
    expect(shortestOrder([[1, 1], [1, 1]])).toEqual([0, 1]);
  });

  it('says what the group could have saved on its one journey; nothing when the order was best', () => {
    const ada = [read('ada', 'DE', '2027-01-01'), read('ada', 'JP', '2027-01-02', 'asia'), read('ada', 'FR', '2027-01-03')];
    const [de, jp, fr] = ada.map(stopOf) as [[number, number], [number, number], [number, number]];
    const expected = distance(de, jp) + distance(jp, fr) - (distance(fr, de) + distance(de, jp));
    // Both lengths are rounded first, as shown: up to 1 km apart.
    expect(Math.abs(savedKilometres(ada) - expected)).toBeLessThanOrEqual(1);
    // Whoever read them: the same three books by two readers are the same journey.
    expect(savedKilometres([...ada.slice(0, 2), read('ben', 'FR', '2027-01-03')])).toBe(savedKilometres(ada));
    expect(savedKilometres([read('ben', 'DE', '2027-01-01'), read('ben', 'FR', '2027-01-02')])).toBe(0);
    expect(savedKilometres([])).toBe(0);
  });
});

describe('FR-STATS-005: top countries', () => {
  it('up to five, most books first, ties by name, without books that have no country', () => {
    const books = ['JP', 'JP', 'DE', 'FR', 'NG', 'CO', 'AU', null, null, null].map((country, i) => read('ada', country, `2027-01-0${String(i)}`));
    expect(topCountries(books, 'en').map((c) => [c.name, c.books])).toEqual([['Japan', 2], ['Australia', 1], ['Colombia', 1], ['France', 1], ['Germany', 1]]);
  });

  it('every line is as long as the board; long names are cut', () => {
    expect(boardLine('Japan', 'en').join('')).toBe('JAPAN       ');
    expect(boardLine('Bosnia and Herzegovina', 'en').join('')).toBe('BOSNIA AND… ');
    expect(boardLine('Vereinigte Staaten', 'de')).toHaveLength(CELLS);
  });

  it('the letters flip and end on the name', () => {
    const until = flapsUntil(2, 3);
    expect(new Set(Array.from({ length: until }, (_, tick) => flap('X', 2, 3, tick))).size).toBeGreaterThan(5);
    expect(flap('X', 2, 3, until)).toBe('X');
    expect(flap('X', 2, 3, Infinity)).toBe('X');
  });
});

describe('FR-STATS-007: book tower', () => {
  it('has more than 100 drawings of its own, all named', () => {
    expect(THINGS.length).toBeGreaterThan(130);
    expect(new Set(THINGS.map((thing) => thing.key)).size).toBe(THINGS.length);
    expect(THINGS.filter((thing) => !(`thing.${thing.key}` in en) || thing.shapes.length === 0)).toEqual([]);
  });

  it('for every height from 1 cm to 20 m at least five things, none more than 40% off', () => {
    for (const cm of heights) {
      const near = thingsNear(cm);
      expect(near.length, `${String(cm)} cm`).toBeGreaterThanOrEqual(5);
      for (const thing of near) expect(Math.max(thing.cm / cm, cm / thing.cm)).toBeLessThanOrEqual(1.4 + 1e-9);
    }
  });

  it('none of the last four comes back', () => {
    for (const cm of [1, 6, 41, 230, 1900]) {
      const random = dice(11);
      const shown: string[] = [];
      for (let i = 0; i < 40; i++) {
        const key = pickThing(cm, shown.slice(-4), random)?.key ?? '';
        expect(shown.slice(-4)).not.toContain(key);
        shown.push(key);
      }
    }
  });

  it('one scale for books and thing, and all of it fits; on a small pile the thing lies on top', () => {
    for (const cm of heights) {
      for (const thing of thingsNear(cm)) {
        const { scale, onTop } = scene(cm, thing);
        const wide = (thing.cm * thing.width) / 100;
        expect(scale * (onTop ? cm + thing.cm : Math.max(cm, thing.cm))).toBeLessThanOrEqual(ROOM.height + 1e-6);
        expect(scale * (onTop ? Math.max(BOOK_WIDTH, wide) : BOOK_WIDTH + wide)).toBeLessThanOrEqual(ROOM.width + 1e-6);
        if (cm <= 10) expect(onTop).toBe(true);
      }
    }
  });
});

describe('FR-STATS-008: passport', () => {
  it('one stamp for each country, from its first book, oldest first', () => {
    const stamps = stampsOf([read('ada', 'JP', '2027-03-01', 'asia'), read('ben', 'JP', '2027-02-01', 'asia'), read('ben', null, '2027-01-01'), read('ada', 'DE', '2027-02-15')]);
    expect(stamps.map((s) => [s.country, s.date])).toEqual([['JP', '2027-02-01'], ['DE', '2027-02-15']]);
  });

  it('every stamped page can be opened, however many countries', () => {
    for (let n = 0; n < 40; n++) {
      const { pages, leaves } = booklet(Array.from({ length: n }, (_, i) => ({ country: String(i), ring: 'asia', date: '' })));
      expect(pages.flat()).toHaveLength(n);
      expect(leaves).toBeGreaterThanOrEqual(2);
      expect(spread(leaves - 1)[1]).toBeGreaterThanOrEqual(pages.length - 1);
    }
    expect(spread(1)).toEqual([-1, 0]);
  });

  it('writes names as passports do and breaks long ones', () => {
    expect(machine('Bücher & Café')).toBe('BUCHER<CAFE');
    expect(stampLines('JAPAN')).toEqual(['JAPAN']);
    expect(stampLines('BOSNIA AND HERZEGOVINA')).toEqual(['BOSNIA AND', 'HERZEGOVINA']);
  });
});
