import type { Ring } from '../map/index.ts';
import type { SeasonBook } from './journey.ts';

export interface Stamp {
  readonly country: string;
  readonly ring: Ring;
  readonly date: string;
}

/** FR-STATS-008: one stamp for each country, from its first book, the oldest first. */
export function stampsOf(finished: readonly SeasonBook[]): Stamp[] {
  const stamps = new Map<string, Stamp>();
  for (const { book } of finished.toSorted((a, b) => (a.book.finishedAt ?? '').localeCompare(b.book.finishedAt ?? ''))) {
    if (book.country && !stamps.has(book.country)) stamps.set(book.country, { country: book.country, ring: book.ring, date: book.finishedAt ?? '' });
  }
  return [...stamps.values()];
}

export const PER_PAGE = 4;

/** FR-STATS-008: the booklet: `pages` with stamps, and how many leaves (the first is the cover) hold them and one empty page. */
export function booklet(stamps: readonly Stamp[]): { readonly pages: readonly (readonly Stamp[])[]; readonly leaves: number } {
  const pages = Array.from({ length: Math.ceil(stamps.length / PER_PAGE) }, (_, i) => stamps.slice(i * PER_PAGE, (i + 1) * PER_PAGE));
  return { pages, leaves: Math.ceil((pages.length + 1) / 2) + 1 };
}

/** The two pages seen with this many leaves turned: left and right (page −1 is the one about the group). */
export const spread = (turned: number): readonly [number, number] => [turned * 2 - 3, turned * 2 - 2];

/** A name as the machine-readable lines of a passport write it. */
export const machine = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '<');

/** A country's name on a stamp: long ones on two lines, broken nearest the middle. */
export function stampLines(name: string): string[] {
  const words = name.split(' ');
  if (name.length <= 12 || words.length < 2) return [name];
  let best = [name, ''];
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    if (Math.max(...lines.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = lines;
  }
  return best;
}
