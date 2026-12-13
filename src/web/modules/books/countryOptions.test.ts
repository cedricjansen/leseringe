import { describe, expect, it } from 'vitest';
import { countryOptions, filterCountries, flagOf } from './countries.ts';

const COUNTRIES = { europe: ['DE', 'AT', 'CH', 'TR', 'DK'], asia: ['JP', 'TR', 'BD'] };

describe('FR-MAP-005: the countries of each ring, in the reader\'s language', () => {
  it('groups them by ring and sorts them by name within each ring', () => {
    const options = countryOptions(['europe', 'asia'], COUNTRIES, 'de');
    expect(options.map((o) => `${o.ring}:${o.name}`)).toEqual([
      'europe:Dänemark',
      'europe:Deutschland',
      'europe:Österreich',
      'europe:Schweiz',
      'europe:Türkei',
      'asia:Bangladesch',
      'asia:Japan',
      'asia:Türkei',
    ]);
  });

  it('filters by what is typed: part of the name, ignoring case and accents, or the code', () => {
    const options = countryOptions(['europe', 'asia'], COUNTRIES, 'de');
    expect(filterCountries(options, 'de').map((o) => o.name)).toEqual(['Deutschland', 'Bangladesch']);
    expect(filterCountries(options, 'TURK').map((o) => o.ring)).toEqual(['europe', 'asia']);
    expect(filterCountries(options, 'ch').map((o) => o.code)).toEqual(['DE', 'AT', 'CH', 'BD']);
    expect(filterCountries(options, 'jp').map((o) => o.name)).toEqual(['Japan']);
    expect(filterCountries(options, '  ')).toHaveLength(8);
  });

  it('shows each country with its flag', () => {
    expect(flagOf('DE')).toBe('\u{1F1E9}\u{1F1EA}');
    expect(flagOf('de')).toBe('');
  });
});
