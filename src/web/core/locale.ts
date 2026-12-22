import icelandic from './data/countries.is.json';

/**
 * NFR-I18N-004: iPhones know Icelandic, Chrome does not and would answer in English. There Norwegian
 * stands in, whose months ("desember") and lists ("og") are written almost the same way; the
 * country names are the app's own. Nobody can choose Norwegian itself.
 */
const STAND_IN: Readonly<Record<string, string>> = { is: 'nb' };

export function knownLocale(locale: string, known = (l: string) => Intl.DateTimeFormat.supportedLocalesOf(l).length > 0): string {
  return known(locale) ? locale : (STAND_IN[locale] ?? locale);
}

/** The names of countries in the reader's language. */
export function countryNames(locale: string): { of: (code: string) => string | undefined } {
  if (locale === STAND_IN['is']) return { of: (code) => (icelandic as Readonly<Record<string, string>>)[code] ?? code };
  return new Intl.DisplayNames([locale], { type: 'region' });
}
