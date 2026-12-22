import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GATHER, takeTurn } from './turns.ts';

describe('FR-STATS-006: the animations take turns', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it('plays what comes into view together one after another, the shortest first', () => {
    const played: string[] = [];
    takeTurn(1800, () => played.push('space'));
    takeTurn(1500, () => played.push('tower'));
    expect(played).toEqual([]);
    vi.advanceTimersByTime(GATHER);
    expect(played).toEqual(['tower']);
    vi.advanceTimersByTime(1499);
    expect(played).toEqual(['tower']);
    vi.advanceTimersByTime(1);
    expect(played).toEqual(['tower', 'space']);
  });

  it('leaves out what was scrolled away meanwhile, and plays the next one at once when nothing runs', () => {
    const played: string[] = [];
    takeTurn(1000, () => played.push('a'));
    const giveBack = takeTurn(2000, () => played.push('b'));
    vi.advanceTimersByTime(GATHER);
    giveBack();
    vi.advanceTimersByTime(1000);
    expect(played).toEqual(['a']);
    takeTurn(500, () => played.push('c'));
    vi.advanceTimersByTime(GATHER);
    expect(played).toEqual(['a', 'c']);
  });
});
