import type { LonLat } from '../map/index.ts';
import { distance, journeyOf, stopOf, type SeasonBook } from './journey.ts';

/** Up to this many places every order is compared; beyond, a very good one is searched. */
const EXACT = 10;

type Table = readonly (readonly number[])[];
const at = (table: Table, a: number, b: number): number => table[a]?.[b] ?? 0;
const lengthOf = (table: Table, order: readonly number[]): number => order.slice(1).reduce((sum, stop, i) => sum + at(table, order[i] ?? stop, stop), 0);

/** The shortest way through all places, by working up from small sets of places (Held and Karp). */
function exact(table: Table): number[] {
  const n = table.length;
  const full = 1 << n;
  // best[set * n + last]: the shortest way through a set of places that ends at one of them.
  const best = new Float64Array(full * n).fill(Infinity);
  for (let i = 0; i < n; i++) best[(1 << i) * n + i] = 0;
  for (let set = 1; set < full; set++) {
    for (let last = 0; last < n; last++) {
      const way = best[set * n + last] ?? Infinity;
      if (way === Infinity) continue;
      for (let next = 0; next < n; next++) {
        if (set & (1 << next)) continue;
        const to = (set | (1 << next)) * n + next;
        best[to] = Math.min(best[to] ?? Infinity, way + at(table, last, next));
      }
    }
  }
  // Back from the best end: each time the place that the shortest way came from.
  const order: number[] = [];
  let set = full - 1;
  let onward: number | null = null;
  while (set > 0) {
    let last = -1;
    let least = Infinity;
    for (let i = 0; i < n; i++) {
      const way = (best[set * n + i] ?? Infinity) + (onward === null ? 0 : at(table, i, onward));
      if (set & (1 << i) && way < least) [last, least] = [i, way];
    }
    order.unshift(last);
    onward = last;
    set &= ~(1 << last);
  }
  return order;
}

/** Turns pieces of the order round for as long as that makes it shorter (2-opt). */
function improve(table: Table, start: readonly number[]): number[] {
  const order = [...start];
  for (let better = true; better; ) {
    better = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const [a, b, c, d] = [order[i - 1], order[i] ?? 0, order[j] ?? 0, order[j + 1]];
        const now = (a === undefined ? 0 : at(table, a, b)) + (d === undefined ? 0 : at(table, c, d));
        const then = (a === undefined ? 0 : at(table, a, c)) + (d === undefined ? 0 : at(table, b, d));
        if (then < now - 1e-6) {
          order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
          better = true;
        }
      }
    }
  }
  return order;
}

/** The shortest order of different places, as far as it can be found. */
function shortestThrough(places: readonly LonLat[]): number[] {
  const table = places.map((a) => places.map((b) => distance(a, b)));
  if (places.length <= EXACT) return exact(table);
  // From the given order and from each place always on to the nearest one, each then improved.
  const starts: number[][] = [places.map((_, i) => i)];
  for (let first = 0; first < places.length; first++) {
    const order = [first];
    const left = new Set(places.keys());
    left.delete(first);
    while (left.size > 0) {
      const here = order.at(-1) ?? first;
      const next = [...left].reduce((a, b) => (at(table, here, b) < at(table, here, a) ? b : a));
      order.push(next);
      left.delete(next);
    }
    starts.push(order);
  }
  return starts.map((order) => improve(table, order)).reduce((a, b) => (lengthOf(table, b) < lengthOf(table, a) ? b : a));
}

/** How long the way is through these places in this order. */
export const wayLength = (stops: readonly LonLat[]): number => stops.slice(1).reduce((sum, stop, i) => sum + distance(stops[i] ?? stop, stop), 0);

/**
 * FR-STATS-012, FR-STATS-015: the shortest order of these stops (their numbers), starting and ending
 * anywhere. Stops in one place follow each other; the given order stays if no other is shorter.
 */
export function shortestOrder(stops: readonly LonLat[]): number[] {
  const given = stops.map((_, i) => i);
  const together = new Map<string, number[]>();
  stops.forEach((stop, i) => together.set(stop.join(), [...(together.get(stop.join()) ?? []), i]));
  const groups = [...together.values()];
  if (groups.length < 2) return given;
  const places = groups.map((group) => stops[group[0] ?? 0] ?? ([0, 0] as const));
  const order = shortestThrough(places);
  // The same way backwards is as short: begin at the end that was read first.
  if ((order[0] ?? 0) > (order.at(-1) ?? 0)) order.reverse();
  const found = order.flatMap((group) => groups[group] ?? []);
  const length = (list: readonly number[]) => wayLength(list.map((i) => stops[i] ?? ([0, 0] as const)));
  return length(found) < length(given) - 0.5 ? found : given;
}

/** FR-STATS-012: the length of the shortest way through all these places. */
export const shortestLength = (stops: readonly LonLat[]): number => wayLength(shortestOrder(stops).map((i) => stops[i] ?? ([0, 0] as const)));

/** FR-STATS-012: the kilometres saved had each member read their books in the shortest order. */
export function savedKilometres(finished: readonly SeasonBook[]): number {
  let saved = 0;
  for (const user of new Set(finished.map((entry) => entry.user.id))) {
    const stops = journeyOf(finished, user).map(stopOf);
    saved += Math.max(0, wayLength(stops) - shortestLength(stops));
  }
  return Math.round(saved);
}
