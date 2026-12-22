import { describe, expect, it } from 'vitest';
import { shorten, SHOWN_CHARS } from './shorten.ts';

describe('FR-BOOK-019: long reviews are shortened', () => {
  it('leaves short ones, and those only a little longer, alone', () => {
    expect(shorten('Wonderful')).toBeNull();
    expect(shorten('word '.repeat(46).trim())).toBeNull();
  });
  it('cuts at the end of a word', () => {
    const short = shorten('wonderful '.repeat(40)) ?? '';
    expect(short.length).toBeLessThanOrEqual(SHOWN_CHARS);
    expect(short.endsWith('wonderful')).toBe(true);
  });
  it('cuts one endless word and never half an emoji', () => {
    expect(shorten('W'.repeat(500))).toBe('W'.repeat(SHOWN_CHARS));
    expect(shorten('📚'.repeat(300))).toBe('📚'.repeat(SHOWN_CHARS));
  });
  it('cuts many short lines', () => {
    expect(shorten('1\n2\n3\n4\n5\n6\n7')).toBe('1\n2\n3\n4\n5');
  });
});
