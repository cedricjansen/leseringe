/**
 * FR-BOOK-010: what was typed into the search: an ISBN (its check digit right or wrong), a DOI,
 * or words. The server reads it the same way; reading it here shows the badge at once and asks
 * nothing for a mistyped ISBN.
 */
export type QueryKind = 'isbn' | 'badIsbn' | 'doi' | 'text';

const DOI = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S{1,200}$/i;

function isbnRight(digits: string): boolean {
  if (digits.length === 13) return [...digits].reduce((sum, d, i) => sum + Number(d) * (i % 2 === 0 ? 1 : 3), 0) % 10 === 0;
  return [...digits].reduce((sum, d, i) => sum + (d === 'X' ? 10 : Number(d)) * (10 - i), 0) % 11 === 0;
}

export function queryKind(query: string): QueryKind {
  const text = query.trim();
  const digits = text.replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:\d{9}[\dX]|\d{13})$/.test(digits) && /^[\d\sX-]+$/i.test(text)) return isbnRight(digits) ? 'isbn' : 'badIsbn';
  return DOI.test(text) ? 'doi' : 'text';
}

const plain = (text: string | null | undefined) =>
  (text ?? '')
    .toLocaleLowerCase('en')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

interface Named {
  readonly title: string;
  readonly author: string | null;
  readonly isbn?: string | null;
}

/** FR-BOOK-009: whether a found book is on the user's list: the same ISBN, or the same title by the same first author. */
export function onList(found: Named, mine: readonly Named[]): boolean {
  const author = plain(found.author?.split(',')[0]);
  return mine.some((book) => (found.isbn && book.isbn === found.isbn) || (plain(book.title) === plain(found.title) && plain(book.author?.split(',')[0]) === author));
}
