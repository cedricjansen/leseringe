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
    expect(ringShapes(0).hole).toContain('a11 6.35 ');
    const level = (shape: string) => Number(/ (\d+(\.\d+)?) a/.exec(shape)?.[1]);
    expect(level(ringShapes(1).hole)).toBeLessThan(level(ringShapes(0).hole));
    expect(chartTop(12)).toBeLessThan(chartTop(3));
    expect(chartTop(1)).toBe(chartTop(5));
  });

  it('each fall is simulated: it speeds up, bounces lower each time, rocks and comes to rest; no two alike', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const { keyframes, duration } = fall(0, 5, random);
    const ys = keyframes.map((frame) => Number(/translate\([^,]+, ([-\d.]+)px\)/.exec(frame.transform)?.[1]));
    // Gravity: each frame's fall is longer than the one before, until it first lands.
    const firstLanding = ys.indexOf(0);
    expect(firstLanding).toBeGreaterThan(5);
    expect((ys[firstLanding - 1] ?? 0) - (ys[firstLanding - 2] ?? 0)).toBeGreaterThan((ys[2] ?? 0) - (ys[1] ?? 0));
    // Bounces: back up, but far lower than the start.
    const bounce = Math.min(...ys.slice(firstLanding));
    expect(bounce).toBeLessThan(0);
    expect(-bounce).toBeLessThan(-(ys[0] ?? 0) / 5);
    // At rest, flat and in place; within two and a half seconds.
    expect(keyframes.at(-1)?.transform).toBe('translate(0.00px, 0.00px) rotate(0.00deg)');
    expect(duration).toBeLessThan(2500);
    expect(keyframes.some((frame) => frame.transform.includes('scale'))).toBe(false);
    // No two alike.
    expect(fall(0, 5, () => 0.2).keyframes[0]?.transform).not.toBe(fall(0, 5, () => 0.8).keyframes[0]?.transform);
    // One after another, and all started within about one and a half seconds even for many rings.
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
