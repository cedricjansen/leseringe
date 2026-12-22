import { describe, expect, it } from 'vitest';
import { advance, burst, momentOf } from './celebration.ts';
import type { Book } from './types.ts';

const book = (ring: string) => ({ ring }) as Book;
const after = (...rings: string[]) => ({ finished: rings.map(book), rings: [...new Set(rings)] });

describe('FR-PROF-005: how big the moment is', () => {
  it('is small when the ring was filled before', () => {
    expect(momentOf(after('asia', 'asia'), book('asia'))).toBe('full');
    expect(momentOf(after('asia', 'europe', 'africa', 'asia'), book('asia'))).toBe('full');
  });
  it('is a milestone for the first, the third and all five rings, as on Activity (FR-BOARD-008)', () => {
    expect(momentOf(after('asia'), book('asia'))).toBe('first');
    expect(momentOf(after('asia', 'europe'), book('europe'))).toBe('new');
    expect(momentOf(after('asia', 'europe', 'africa'), book('africa'))).toBe('third');
    expect(momentOf(after('asia', 'europe', 'africa', 'oceania'), book('oceania'))).toBe('new');
    expect(momentOf(after('asia', 'europe', 'africa', 'oceania', 'americas'), book('americas'))).toBe('all');
  });
});

describe('FR-PROF-005: confetti', () => {
  it('flies up, falls down and is over in the end', () => {
    let bits = burst(100, 100, { count: 40, colours: ['red', 'blue'], fan: 1 });
    expect(bits).toHaveLength(40);
    expect(new Set(bits.map((b) => b.colour))).toEqual(new Set(['red', 'blue']));
    expect(bits.every((b) => b.vy < 0)).toBe(true);
    for (let i = 0; i < 30; i++) bits = advance(bits, 1 / 60);
    expect(bits.some((b) => b.vy > 0)).toBe(true);
    for (let i = 0; i < 120; i++) bits = advance(bits, 1 / 60);
    expect(bits).toEqual([]);
  });
});
