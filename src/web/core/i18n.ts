import { createContext, useContext } from 'react';
import { knownLocale } from './locale.ts';

/** Interface text of one language: flat keys, "{name}" for values filled in at runtime. */
export type Messages = Readonly<Record<string, string>>;
export type Catalog = Readonly<Record<string, Messages>>;

/** The language every other one must match key for key. */
export const BASE_LANGUAGE = 'en';
const STORAGE_KEY = 'language';

/**
 * NFR-I18N-001: all interface text comes from language files. The core's are in i18n/<lang>.json;
 * a module's are in modules/<module>/i18n/<lang>.json, and their keys get the module's name in
 * front ("books.title"). A new language needs only new files.
 */
export function buildCatalog(files: Readonly<Record<string, Messages>>): Catalog {
  const catalog: Record<string, Record<string, string>> = {};
  for (const [path, messages] of Object.entries(files)) {
    const match = /(?:^|\/)(?:modules\/([a-z][a-z0-9-]*)\/)?i18n\/([a-z]{2,3})\.json$/.exec(path);
    if (!match) throw new Error(`Unexpected language file ${path}.`);
    const [, module, language = ''] = match;
    const target = (catalog[language] ??= {});
    for (const [key, text] of Object.entries(messages)) target[module ? `${module}.${key}` : key] = text;
  }
  return catalog;
}

/** Keys that a language lacks, or has but the base language does not. */
export function compareKeys(catalog: Catalog): Record<string, { missing: string[]; extra: string[] }> {
  const base = Object.keys(catalog[BASE_LANGUAGE] ?? {});
  const result: Record<string, { missing: string[]; extra: string[] }> = {};
  for (const [language, messages] of Object.entries(catalog)) {
    const keys = Object.keys(messages);
    result[language] = { missing: base.filter((k) => !keys.includes(k)), extra: keys.filter((k) => !base.includes(k)) };
  }
  return result;
}

export type Translate = (key: string, values?: Readonly<Record<string, string | number>>) => string;

export function translator(catalog: Catalog, language: string): Translate {
  const messages = catalog[language] ?? catalog[BASE_LANGUAGE] ?? {};
  return (key, values) => {
    const text = messages[key];
    if (text === undefined) {
      // Missing text fails tests and development builds loudly; users see the key instead of a crash.
      if (import.meta.env.DEV || import.meta.env.MODE === 'test') throw new Error(`Missing text "${key}" for ${language}.`);
      return key;
    }
    return text.replace(/\{(\w+)\}/g, (whole, name: string) => (values?.[name] !== undefined ? String(values[name]) : whole));
  };
}

/** NFR-I18N-002: the saved choice, else the device's preferred languages, else English. */
export function chooseLanguage(available: readonly string[], saved: string | null, preferred: readonly string[]): string {
  if (saved && available.includes(saved)) return saved;
  for (const tag of preferred) {
    const language = tag.toLowerCase().split('-')[0] ?? '';
    if (available.includes(language)) return language;
  }
  return BASE_LANGUAGE;
}

/** Saved on this device. With accounts (T06) the choice is also saved per user. */
export const languageStore = {
  load(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  },
  save(language: string): void {
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Private mode or storage switched off: the choice lasts for this visit only.
    }
  },
};

export interface I18n {
  readonly language: string;
  /** NFR-I18N-003: the regional format for dates and numbers, e.g. "es-MX" for Spanish. */
  readonly locale: string;
  readonly languages: readonly { readonly code: string; readonly name: string; readonly flag: string }[];
  readonly t: Translate;
  /** Dates follow the chosen language (NFR-I18N-002). */
  readonly formatDate: (date: Date, options?: Intl.DateTimeFormatOptions) => string;
  readonly setLanguage: (language: string) => void;
}

export function createI18n(catalog: Catalog, language: string, setLanguage: (language: string) => void): I18n {
  const t = translator(catalog, language);
  const locale = knownLocale(catalog[language]?.['language.locale'] ?? language);
  const languages = Object.keys(catalog)
    .sort()
    // language.flag names the flag image in public/flags/, e.g. "gb" for flags/gb.svg.
    .map((code) => ({ code, name: catalog[code]?.['language.name'] ?? code, flag: catalog[code]?.['language.flag'] ?? code }));
  const dates = new Map<string, Intl.DateTimeFormat>();
  return {
    language,
    locale,
    languages,
    t,
    setLanguage,
    formatDate(date, options = { dateStyle: 'medium' }) {
      const key = JSON.stringify(options);
      let format = dates.get(key);
      if (!format) dates.set(key, (format = new Intl.DateTimeFormat(locale, options)));
      return format.format(date);
    },
  };
}

export const I18nContext = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error('useI18n needs an I18nContext provider.');
  return i18n;
}
