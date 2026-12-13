import { describe, expect, it } from 'vitest';
import { borderOf, insideCountry } from './borders.ts';
import { COUNTRIES } from './regions.ts';

describe('FR-MAP-006: whether a place lies in a country', () => {
  it('knows the borders of every country the app offers', () => {
    const missing = Object.values(COUNTRIES).flat().filter((country) => !borderOf(country));
    expect(missing).toEqual([]);
  });
  it('finds capitals in their own country and not in their neighbours\'', () => {
    expect(insideCountry('DE', 13.4, 52.52)).toBe(true);
    expect(insideCountry('PL', 13.4, 52.52)).toBe(false);
    expect(insideCountry('FR', 2.35, 48.86)).toBe(true);
    expect(insideCountry('RU', 135.07, 48.48)).toBe(true);
    expect(insideCountry('US', -149.9, 61.2)).toBe(true);
    // Natural Earth's 1:50m Vatican lies about 1 km west of the real one; the app draws that outline.
    expect(insideCountry('VA', 12.434, 41.902)).toBe(true);
    expect(insideCountry('IT', 12.434, 41.902)).toBe(false);
    expect(insideCountry('ZA', 27.48, -29.31)).toBe(false);
    expect(insideCountry('LS', 27.48, -29.31)).toBe(true);
  });
  it('refuses the sea and unknown countries', () => {
    expect(insideCountry('DE', 4, 55)).toBe(false);
    expect(insideCountry('XX', 13.4, 52.52)).toBe(false);
    expect(insideCountry('__proto__', 0, 0)).toBe(false);
  });
});
