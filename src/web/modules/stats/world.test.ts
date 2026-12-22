import { describe, expect, it } from 'vitest';
import type { SeasonBook } from './journey.ts';
import { REGION_OF, REGIONS, ringOf, unexplored } from './regions.ts';
import { DOTS, MAP_HEIGHT, onMap, shortestWay, wayPath } from './world.ts';

const entry = (country: string | null, ring: SeasonBook['book']['ring']): SeasonBook => ({
  user: { id: 'ada', displayName: 'Ada' },
  pin: null,
  book: { id: '1', title: 'Book', author: null, coverUrl: null, ring, country, pages: null, finishedAt: '2027-01-01' },
});

describe('FR-STATS-003: the way on the schematic map', () => {
  it('bends over the globe: Berlin to Tokyo passes far north', () => {
    const way = shortestWay([13.4, 52.5], [139.7, 35.7]);
    expect(way[0]?.[0]).toBeCloseTo(13.4);
    expect(way.at(-1)?.[1]).toBeCloseTo(35.7);
    expect(Math.max(...way.map(([, lat]) => lat))).toBeGreaterThan(60);
  });

  it('leaves at one edge and comes back at the other, never a line across the whole map', () => {
    const east = wayPath(shortestWay([139.7, 35.7], [-99, 19.4]));
    expect(east).toMatch(/L360 [\d.]+M0 /);
    const west = wayPath(shortestWay([-99, 19.4], [139.7, 35.7]));
    expect(west).toMatch(/L0 [\d.]+M360 /);
    for (const path of [east, west]) {
      const pieces = path.split('M').filter(Boolean).map((piece) => piece.split('L').map((point) => Number(point.split(' ')[0])));
      expect(pieces).toHaveLength(2);
      for (const xs of pieces) xs.slice(1).forEach((x, i) => expect(Math.abs(x - (xs[i] ?? x))).toBeLessThan(20));
    }
  });

  it('leaves the map over the South Pole instead of running along its edge', () => {
    const path = wayPath(shortestWay([8, 9.5], [172, -41]));
    expect(path.split('M').filter(Boolean)).toHaveLength(2);
    expect(path).not.toContain('NaN');
  });

  it('copes with staying in place and with the other side of the Earth', () => {
    expect(wayPath(shortestWay([10, 10], [10, 10]))).toMatch(/^M[\d. ]+$/);
    expect(wayPath(shortestWay([0, 0], [180, 0]))).not.toContain('NaN');
    expect(wayPath([])).toBe('');
  });

  it('places lie on their country\u2019s dots', () => {
    const [x, y] = onMap([13.4, 52.5]);
    const dots = [...(DOTS['DE'] ?? '').matchAll(/M([\d.]+) ([\d.]+)/g)].map((m) => Math.hypot(Number(m[1]) - x, Number(m[2]) - y));
    expect(Math.min(...dots)).toBeLessThan(3);
    expect(MAP_HEIGHT).toBeGreaterThan(150);
  });
});

describe('FR-STATS-009: regions not read yet', () => {
  it('every country that can be chosen belongs to a region', () => {
    const files = import.meta.glob<string>('../../../server/modules/books/regions.ts', { query: '?raw', import: 'default', eager: true });
    const lists = Object.values(files).join('');
    const countries = [...lists.matchAll(/'([A-Z]{2})'/g)].map((m) => m[1] ?? '');
    expect(countries.length).toBeGreaterThan(150);
    expect(countries.filter((country) => !REGION_OF[country])).toEqual([]);
  });

  it('lists what is left; a book without a country counts for its ring only', () => {
    expect(unexplored([])).toEqual({ regions: REGIONS, rings: ['europe', 'asia', 'africa', 'oceania', 'americas'] });
    const { regions, rings } = unexplored([entry('DE', 'europe'), entry('JP', 'asia'), entry(null, 'africa')]);
    expect(regions).not.toContain('westernEurope');
    expect(regions).not.toContain('eastAsia');
    expect(regions).toHaveLength(REGIONS.length - 2);
    expect(rings).toEqual(['oceania', 'americas']);
    expect(ringOf('caribbean')).toBe('americas');
  });
});
