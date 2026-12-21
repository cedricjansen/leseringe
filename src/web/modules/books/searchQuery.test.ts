import { describe, expect, it } from 'vitest';
import { onList, queryKind } from './searchQuery.ts';

describe('FR-BOOK-010: the search recognises ISBN and DOI as typed', () => {
  it('reads ISBN-10 and ISBN-13 with or without hyphens, and a wrong check digit', () => {
    expect(queryKind('978-0-307-27108-2')).toBe('isbn');
    expect(queryKind('9780307271082')).toBe('isbn');
    expect(queryKind('0-306-40615-2')).toBe('isbn');
    expect(queryKind('349923456x')).toBe(queryKind('349923456X'));
    expect(queryKind('9780307271083')).toBe('badIsbn');
    expect(queryKind('1984')).toBe('text');
    expect(queryKind('Der Schwarm')).toBe('text');
  });

  it('reads a DOI, also as a link', () => {
    expect(queryKind('10.1000/xyz123')).toBe('doi');
    expect(queryKind('https://doi.org/10.1000/xyz123')).toBe('doi');
    expect(queryKind('doi:10.1000/xyz123')).toBe('doi');
    expect(queryKind('10.1000')).toBe('text');
  });
});

describe('FR-BOOK-009: results already on the list are marked', () => {
  const mine = [{ title: 'Der Schwarm', author: 'Frank Schätzing' }, { title: 'Momo', author: 'Michael Ende', isbn: '9783522202109' }];
  it('by ISBN, or by title and first author written another way', () => {
    expect(onList({ title: 'der schwarm!', author: 'Frank Schatzing, Someone' }, mine)).toBe(true);
    expect(onList({ title: 'Momo (Taschenbuch)', author: null, isbn: '9783522202109' }, mine)).toBe(true);
    expect(onList({ title: 'Der Schwarm', author: 'Another Author' }, mine)).toBe(false);
  });
});
