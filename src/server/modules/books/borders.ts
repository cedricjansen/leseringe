import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A country's outline: polygons, each an outer ring followed by its holes, as [lon, lat]. */
export type Border = readonly (readonly (readonly (readonly [number, number])[])[])[];

let borders: Readonly<Record<string, Border>> | undefined;

/**
 * FR-MAP-006: the borders of every country the app knows, from Natural Earth's 1:50m countries
 * (public domain), to about 100 m. Read once, on first use.
 */
function all(): Readonly<Record<string, Border>> {
  borders ??= JSON.parse(readFileSync(join(import.meta.dirname, 'data', 'borders.json'), 'utf8')) as Record<string, Border>;
  return borders;
}

export function borderOf(country: string): Border | undefined {
  return Object.hasOwn(all(), country) ? all()[country] : undefined;
}

/** Whether a point lies in a ring (even-odd rule). */
function inRing(ring: readonly (readonly [number, number])[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] ?? [0, 0];
    const [xj, yj] = ring[j] ?? [0, 0];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** FR-MAP-006: whether a place lies inside a country: in one of its polygons and none of its holes. */
export function insideCountry(country: string, lon: number, lat: number): boolean {
  const border = borderOf(country);
  if (!border) return false;
  return border.some(([outer, ...holes]) => outer !== undefined && inRing(outer, lon, lat) && !holes.some((hole) => inRing(hole, lon, lat)));
}
