import { describe, expect, it } from 'vitest';
import { coast, drag, MAX_PAGES, MIN_PAGES, PAGE_WIDTH, release, restingAt, typedPages, type Dial } from './dial.ts';

const settle = (dial: Dial) => {
  let now = dial;
  for (let i = 0; i < 1000; i++) {
    const next = coast(now, 16);
    now = next.dial;
    if (next.resting) return now.at;
  }
  throw new Error('Never rests.');
};
const swipe = (dx: number, steps: number, ms: number) => {
  let dial = restingAt(300);
  for (let i = 0; i < steps; i++) dial = drag(dial, dx / steps, ms);
  return dial;
};

describe('FR-BOOK-017: the page dial', () => {
  it('dragged slowly, goes page by page', () => {
    expect(settle(release(swipe(-5 * PAGE_WIDTH, 15, 40), 120))).toBe(305);
    expect(settle(release(swipe(2 * PAGE_WIDTH, 6, 40), 120))).toBe(298);
  });

  it('one uneven touch event does not make a slow drag jump', () => {
    let dial = restingAt(300);
    for (const ms of [40, 40, 1, 60, 40]) dial = drag(dial, -PAGE_WIDTH / 5, ms);
    expect(settle(release(dial, 120))).toBe(301);
  });

  it('flicked, coasts on by many pages and settles on a whole one', () => {
    const flicked = swipe(-160, 8, 10);
    const rest = settle(release(flicked, 5));
    expect(rest).toBeGreaterThan(400);
    expect(Number.isInteger(rest)).toBe(true);
    expect(rest).toBeGreaterThan(settle(release(flicked, 200)));
  });

  it('stays between the fewest and the most pages', () => {
    expect(restingAt(-5).at).toBe(MIN_PAGES);
    expect(settle({ at: 5, speed: -3, finger: 0 })).toBe(MIN_PAGES);
    expect(settle({ at: MAX_PAGES - 5, speed: 3, finger: 0 })).toBe(MAX_PAGES);
  });

  it('the field takes digits only', () => {
    expect(typedPages('4a5x0')).toBe(450);
    expect(typedPages('007')).toBe(7);
    expect(typedPages('abc')).toBeNull();
    expect(typedPages('0')).toBeNull();
    expect(typedPages('99999')).toBe(MAX_PAGES);
  });
});
