import { bookPlace, type LonLat, type Ring } from '../map/index.ts';

/** A book of the group's season as the server sends it, with its reader (FR-STATS-001). */
export interface SeasonBook {
  readonly user: { readonly id: string; readonly displayName: string };
  /** FR-MAP-006: where the reader put the pin; null for its automatic place. */
  readonly pin: LonLat | null;
  readonly book: {
    readonly id: string;
    readonly title: string;
    readonly author: string | null;
    readonly coverUrl: string | null;
    readonly ring: Ring;
    readonly country: string | null;
    readonly pages: number | null;
    readonly finishedAt: string | null;
  };
}

export interface GroupStats {
  readonly season: number;
  readonly reading: readonly SeasonBook[];
  readonly finished: readonly SeasonBook[];
}

/** The Earth's mean radius and its way around, in kilometres. */
const RADIUS = 6371;
export const AROUND_EARTH = 40_075;
const RAD = Math.PI / 180;

type Vector = readonly [number, number, number];
const vector = ([lon, lat]: LonLat): Vector => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

/** The angle between two places, seen from the middle of the Earth. */
function angleBetween(from: LonLat, to: LonLat): number {
  const a = vector(from);
  const b = vector(to);
  return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
}

/** FR-STATS-004: the shortest way between two places over the globe, in kilometres. */
export const distance = (from: LonLat, to: LonLat): number => (from[0] === to[0] && from[1] === to[1] ? 0 : angleBetween(from, to) * RADIUS);

/**
 * FR-STATS-003, FR-STATS-004: a book's stop: where its reader put the pin, else its country, else
 * the middle of its ring's continent. Without the nudge that spreads the map's pins.
 */
export const stopOf = (entry: SeasonBook): LonLat => entry.pin ?? bookPlace(entry.book);

/** FR-STATS-003: the finished books of one person, or of everyone together (null), in the order they were finished. */
export function journeyOf(finished: readonly SeasonBook[], userId: string | null): SeasonBook[] {
  return finished
    .filter((entry) => userId === null || entry.user.id === userId)
    .sort((a, b) => (a.book.finishedAt ?? '').localeCompare(b.book.finishedAt ?? '') || a.book.id.localeCompare(b.book.id));
}

/** FR-STATS-004: every member's journey added up, in whole kilometres. */
export function groupKilometres(finished: readonly SeasonBook[]): number {
  let total = 0;
  for (const user of new Set(finished.map((entry) => entry.user.id))) {
    const stops = journeyOf(finished, user).map(stopOf);
    stops.slice(1).forEach((stop, i) => (total += distance(stops[i] ?? stop, stop)));
  }
  return Math.round(total);
}

/** FR-STATS-002: the pages known, and from how many of the finished books. */
export function pagesRead(finished: readonly SeasonBook[]): { readonly pages: number; readonly known: number; readonly books: number } {
  const counts = finished.flatMap((entry) => (entry.book.pages === null ? [] : [entry.book.pages]));
  return { pages: counts.reduce((sum, n) => sum + n, 0), known: counts.length, books: finished.length };
}

/** FR-STATS-004: how long the plane flies (ms): a little longer for more rounds, so few kilometres go slowly and many fast. */
export const flightTime = (kilometres: number): number => 3200 + Math.min(1800, (kilometres / AROUND_EARTH) * 300);

/** FR-STATS-004: how far it has flown at a share (0 to 1) of that time: setting off and landing gently. */
export const flown = (kilometres: number, share: number): number => {
  const p = Math.max(0, Math.min(1, share));
  return kilometres * p * p * (3 - 2 * p);
};
