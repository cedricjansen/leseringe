import { describe, expect, it } from 'vitest';
import { countryNames, knownLocale } from './locale.ts';

describe('NFR-I18N-004: Icelandic, also in browsers that do not know it', () => {
  it('uses Icelandic where it is known, else Norwegian months with Icelandic countries', () => {
    expect(knownLocale('is', () => true)).toBe('is');
    expect(knownLocale('is', () => false)).toBe('nb');
    expect(knownLocale('es-MX', () => false)).toBe('es-MX');
    for (const locale of ['is', 'nb']) expect(['DE', 'IS', 'JP'].map((code) => countryNames(locale).of(code))).toEqual(['Þýskaland', 'Ísland', 'Japan']);
    expect(countryNames('de').of('IS')).toBe('Island');
  });
});
