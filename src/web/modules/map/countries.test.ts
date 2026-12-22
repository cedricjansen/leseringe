import { describe, expect, it } from 'vitest';
import countries from './data/countries.json';

type Point = readonly [number, number];

/** How far a point lies from the line between two others, in degrees. */
function away([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const length = (bx - ax) ** 2 + (by - ay) ** 2;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
  return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay));
}

/** The points where an outline runs out and straight back along itself. */
function spikes(ring: readonly Point[]): Point[] {
  const points = ring.slice(0, -1);
  return points.filter((tip, i) => {
    const before = points[(i + points.length - 1) % points.length] ?? tip;
    const after = points[(i + 1) % points.length] ?? tip;
    const long = Math.min(Math.hypot(tip[0] - before[0], tip[1] - before[1]), Math.hypot(tip[0] - after[0], tip[1] - after[1])) > 0.1;
    return long && Math.min(away(before, tip, after), away(after, tip, before)) < 0.02;
  });
}

describe('FR-MAP-001: the built-in outlines', () => {
  it('finds a spike', () => {
    expect(spikes([[0, 0], [4, 0], [4, 4], [4, 1], [0, 1], [0, 0]])).toEqual([[4, 4]]);
  });
  it('have no spikes, which the map would fill as dark slivers', () => {
    const features = countries.features as unknown as { properties: { c?: string }; geometry: { type: string; coordinates: unknown } }[];
    const found = features.flatMap(({ properties, geometry }) => {
      const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as Point[][][];
      return polygons.flat().flatMap((ring) => spikes(ring).map((tip) => `${properties.c ?? '?'} ${tip.join(',')}`));
    });
    expect(found).toEqual([]);
  });
});
