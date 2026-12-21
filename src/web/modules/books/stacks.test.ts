import { describe, expect, it } from 'vitest';
import { booksPerRing, chartTop, fall, MAX_OFFSET, MAX_RINGS, restOffsets, ringsFor, ringShapes } from './stacks.ts';

describe('FR-PROF-006: the season as stacks of rings', () => {
  it('one ring per book up to twelve; past that each ring stands for a share, and any book shows', () => {
    expect(booksPerRing([6, 3, 0, 1, 4])).toBe(1);
    expect(booksPerRing([12])).toBe(1);
    expect(booksPerRing([13, 2])).toBe(2);
    expect(booksPerRing([40, 1])).toBe(4);
    expect(ringsFor(40, 4)).toBe(MAX_RINGS - 2);
    expect(ringsFor(1, 4)).toBe(1);
    expect(ringsFor(0, 4)).toBe(0);
  });

  it('rings lie one above the other in isometric view, and the drawing has room for the tallest stack', () => {
    // A circle seen isometrically: 1/√3 as tall as wide.
    expect(ringShapes(0).hole).toContain('a10 5.77 ');
    const level = (shape: string) => Number(/ (\d+(\.\d+)?) a/.exec(shape)?.[1]);
    expect(level(ringShapes(1).hole)).toBeLessThan(level(ringShapes(0).hole));
    expect(chartTop(12)).toBeLessThan(chartTop(3));
    expect(chartTop(1)).toBe(chartTop(5));
  });

  it('each fall differs with chance, speeds up, bounces lower and settles still, without cartoon squash', () => {
    const one = fall(0, 5, () => 0.1);
    const other = fall(0, 5, () => 0.9);
    expect(one.keyframes[0]?.transform).not.toBe(other.keyframes[0]?.transform);
    expect(one.duration).not.toBe(other.duration);
    expect(one.keyframes[0]?.easing).toBe('cubic-bezier(0.55, 0, 1, 0.45)');
    expect(one.keyframes.some((frame) => frame.transform?.includes('scale'))).toBe(false);
    expect(one.keyframes.at(-1)?.transform).toBe('translate(0px, 0px) rotate(0deg)');
    // One after another, and all within about two seconds even for many rings.
    expect(fall(3, 5, () => 0).delay).toBeGreaterThan(fall(2, 5, () => 0).delay);
    expect(fall(59, 60, () => 1).delay).toBeLessThan(1600);
  });

  it('rings come to rest a little left or right of the one below, at random, never far off', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const offsets = restOffsets(12, random);
    expect(offsets).toHaveLength(12);
    expect(new Set(offsets).size).toBeGreaterThan(3);
    expect(offsets.every((x) => Math.abs(x) <= MAX_OFFSET)).toBe(true);
    for (let i = 1; i < offsets.length; i++) expect(Math.abs((offsets[i] ?? 0) - (offsets[i - 1] ?? 0))).toBeLessThanOrEqual(3.6);
    expect(restOffsets(3, () => 0.5)).toEqual([0, 0, 0]);
  });
});
