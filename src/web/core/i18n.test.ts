import { describe, expect, it } from 'vitest';
import { catalog } from './catalog.ts';
import { buildCatalog, chooseLanguage, compareKeys, createI18n, translator } from './i18n.ts';
import { TABS } from './module.ts';

/** Every source file of the frontend, as text. */
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true });

describe('NFR-I18N-001: all interface text comes from language files', () => {
  it('has every key in every language, and no extra ones', () => {
    for (const [language, diff] of Object.entries(compareKeys(catalog))) {
      expect({ language, ...diff }).toEqual({ language, missing: [], extra: [] });
    }
  });

  it('NFR-I18N-005: every language fills in only values it is given, and Spanish is Mexican', () => {
    const values = (text = '') => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const [language, messages] of Object.entries(catalog))
      for (const [key, text] of Object.entries(messages)) expect({ language, key, unknown: values(text).filter((value) => !values(catalog['en']?.[key]).includes(value)) }).toEqual({ language, key, unknown: [] });
    const spanish = Object.values(catalog['es'] ?? {}).join('\n');
    expect(spanish).not.toMatch(/\b(vuestr[oa]s?|vosotros|móvil|patatas?|ordenador|\w+(áis|éis))\b/i);
  });

  it('has a text for every key the code uses', () => {
    const used = new Set<string>();
    for (const source of Object.values(sources)) {
      for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) used.add(match[1] ?? '');
    }
    for (const tab of TABS) used.add(`tab.${tab}`);
    expect(used.size).toBeGreaterThan(5);
    const english = catalog['en'] ?? {};
    expect([...used].filter((key) => !(key in english))).toEqual([]);
  });

  it('fails loudly on a missing key', () => {
    expect(() => translator({ en: {} }, 'en')('nope')).toThrow(/Missing text "nope"/);
  });

  it('fills in values', () => {
    expect(translator({ en: { v: 'Version {version}' } }, 'en')('v', { version: '1.2.3-abcdef0' })).toBe('Version 1.2.3-abcdef0');
  });

  it("gives modules' keys the module name, so a new language needs only new files", () => {
    const built = buildCatalog({
      '../i18n/fr.json': { 'tab.me': 'Moi' },
      '../modules/books/i18n/fr.json': { title: 'Titre' },
    });
    expect(built).toEqual({ fr: { 'tab.me': 'Moi', 'books.title': 'Titre' } });
  });
});

describe('NFR-I18N-002: German and English, switchable', () => {
  it('NFR-I18N-003, NFR-I18N-004: includes German, English, Spanish (Mexico) and Icelandic', () => {
    expect(Object.keys(catalog).sort()).toEqual(['de', 'en', 'es', 'is']);
    expect(createI18n(catalog, 'es', () => undefined).t('tab.me')).toBe('Yo');
    // Dates and numbers in Mexican format.
    expect(createI18n(catalog, 'es', () => undefined).locale).toBe('es-MX');
    expect(createI18n(catalog, 'es', () => undefined).formatDate(new Date('2027-03-05T12:00:00Z'), { dateStyle: 'short' })).toBe('05/03/27');
    expect(createI18n(catalog, 'is', () => undefined).t('tab.me')).toBe('Ég');
    expect(createI18n(catalog, 'de', () => undefined).t('tab.me')).toBe('Ich');
    expect(createI18n(catalog, 'en', () => undefined).t('tab.me')).toBe('Me');
  });

  it('uses the saved choice, else the device language, else English', () => {
    expect(chooseLanguage(['de', 'en'], 'de', ['en-US'])).toBe('de');
    expect(chooseLanguage(['de', 'en'], 'xx', ['fr-FR', 'de-AT'])).toBe('de');
    expect(chooseLanguage(['de', 'en'], null, ['fr-FR'])).toBe('en');
  });

  it('shows dates in the chosen language', () => {
    const date = new Date(Date.UTC(2027, 2, 1, 12));
    const options = { dateStyle: 'long', timeZone: 'UTC' } as const;
    expect(createI18n(catalog, 'de', () => undefined).formatDate(date, options)).toBe('1. März 2027');
    expect(createI18n(catalog, 'en', () => undefined).formatDate(date, options)).toBe('March 1, 2027');
  });
});

describe('NFR-I18N-002: each language shows its flag', () => {
  it('has a flag image for every language file', () => {
    const flags = import.meta.glob('../public/flags/*.svg');
    for (const { flag } of createI18n(catalog, 'en', () => undefined).languages) {
      expect(Object.keys(flags)).toContain(`../public/flags/${flag}.svg`);
    }
  });
});
