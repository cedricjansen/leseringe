import { countryNames } from '../../core/locale.ts';
import type { SeasonBook } from './journey.ts';

export interface CountryCount {
  readonly code: string;
  readonly name: string;
  readonly books: number;
}

/** FR-STATS-005: the countries with the most finished books, ties by name; books without a country do not count. */
export function topCountries(finished: readonly SeasonBook[], locale: string, most = 5): CountryCount[] {
  const names = countryNames(locale);
  const counts = new Map<string, number>();
  for (const { book } of finished) if (book.country) counts.set(book.country, (counts.get(book.country) ?? 0) + 1);
  return [...counts]
    .map(([code, books]) => ({ code, books, name: names.of(code) ?? code }))
    .sort((a, b) => b.books - a.books || a.name.localeCompare(b.name, locale))
    .slice(0, most);
}

/** How many letters a line of the board has. */
export const CELLS = 12;

/** FR-STATS-005: a name in capitals, exactly as long as a line; a longer one is cut with "…". */
export function boardLine(name: string, locale: string): string[] {
  const letters = Array.from(name.toLocaleUpperCase(locale));
  const shown = letters.length <= CELLS ? letters : [...Array.from(letters.slice(0, CELLS - 1).join('').trimEnd()), '…'];
  return Array.from({ length: CELLS }, (_, i) => shown[i] ?? ' ');
}

const LETTERS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Which letter a flap shows at a moment: it turns through the alphabet until its turn to stop, left to right, line by line. */
export function flap(end: string, row: number, column: number, tick: number): string {
  if (tick >= flapsUntil(row, column)) return end;
  return LETTERS[(tick * 7 + row * 5 + column * 11) % LETTERS.length] ?? ' ';
}

export const flapsUntil = (row: number, column: number): number => 7 + row * 5 + column + ((row * 7 + column * 5) % 6);
