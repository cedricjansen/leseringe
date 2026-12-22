import type { LonLat } from '../map/index.ts';
import world from './data/world.json';

/** The schematic world: dots by country, on a Miller map from 56° south to 78° north, 360 units wide. */
export const DOTS: Readonly<Record<string, string>> = world;

const RAD = Math.PI / 180;
const miller = (lat: number) => (1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD))) / RAD;
const TOP = miller(78);
export const MAP_WIDTH = 360;
export const MAP_HEIGHT = Math.round((TOP - miller(-56)) * 10) / 10;

type Point = readonly [number, number];

const SOUTH = -56;
const NORTH = 78;

/** Whether the schematic map reaches as far north or south as this place. */
export const onSheet = ([, lat]: LonLat): boolean => lat >= SOUTH && lat <= NORTH;

/** Where a place is on the schematic map. */
export const onMap = ([lon, lat]: LonLat): Point => [lon + 180, TOP - miller(Math.max(SOUTH, Math.min(NORTH, lat)))];

/** FR-STATS-003: the shortest way from one place to another over the globe, a point about every two degrees. */
export function shortestWay(from: LonLat, to: LonLat): LonLat[] {
  const vector = ([lon, lat]: LonLat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)] as const;
  const a = vector(from);
  const b = vector(to);
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  // The same place, or exactly opposite ones, between which every way is as short.
  if (Math.sin(angle) < 1e-6) return angle < 1 ? [from] : [from, to];
  const steps = Math.max(2, Math.ceil(angle / RAD / 2));
  return Array.from({ length: steps + 1 }, (_, i): LonLat => {
    const p = Math.sin((1 - i / steps) * angle) / Math.sin(angle);
    const q = Math.sin((i / steps) * angle) / Math.sin(angle);
    const [x, y, z] = [p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2]];
    return [Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
  });
}

/** FR-STATS-003: a way as an SVG path; it leaves the map at one edge and comes back in at the other. */
export function wayPath(places: readonly LonLat[]): string {
  let path = '';
  let last: Point | null = null;
  for (const place of places) {
    // Over a pole the way leaves the map and comes back in further on.
    if (!onSheet(place)) {
      last = null;
      continue;
    }
    const [x, y] = onMap(place);
    if (last && Math.abs(x - last[0]) > MAP_WIDTH / 2) {
      const east = x < last[0];
      const beyond = x + (east ? MAP_WIDTH : -MAP_WIDTH);
      const share = ((east ? MAP_WIDTH : 0) - last[0]) / (beyond - last[0] || 1);
      const edge = (last[1] + (y - last[1]) * share).toFixed(1);
      path += `L${east ? '360' : '0'} ${edge}M${east ? '0' : '360'} ${edge}`;
    }
    path += `${last ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    last = [x, y];
  }
  return path;
}
