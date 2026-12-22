import { countryNames } from '../../core/locale.ts';

/** A country on offer: the ring it is listed under, its code, name and flag (FR-MAP-005). */
export interface CountryOption {
  readonly ring: string;
  readonly code: string;
  readonly name: string;
  readonly flag: string;
}

/** The flag of a country code, as the pair of regional indicator letters every phone shows as a flag. */
export function flagOf(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

function namer(locale: string): (code: string) => string {
  try {
    const names = countryNames(locale);
    return (code) => names.of(code) ?? code;
  } catch {
    return (code) => code;
  }
}

/** Countries of the given rings, by name in the reader's language, sorted within each ring. */
export function countryOptions(rings: readonly string[], countries: Readonly<Record<string, readonly string[]>>, locale: string): CountryOption[] {
  const name = namer(locale);
  return rings.flatMap((ring) =>
    (countries[ring] ?? [])
      .map((code) => ({ ring, code, name: name(code), flag: flagOf(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale)),
  );
}

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

/** Typing filters the list: names containing the text (ignoring case and accents), or the exact code. */
export function filterCountries(options: readonly CountryOption[], query: string): CountryOption[] {
  const wanted = plain(query.trim());
  if (!wanted) return [...options];
  return options.filter((option) => plain(option.name).includes(wanted) || option.code.toLowerCase() === wanted);
}
