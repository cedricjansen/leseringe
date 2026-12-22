import type { LonLat } from '../map/index.ts';
import { distance, journeyOf, stopOf, type SeasonBook } from './journey.ts';

/** Up to this many places every order is compared; beyond, a very good one is searched. */
const EXACT = 10;

type Table = readonly (readonly number[])[];
const at = (table: Table, a: number, b: number): number => table[a]?.[b] ?? 0;
const lengthOf = (table: Table, order: readonly number[]): number => order.slice(1).reduce((sum, stop, i) => sum + at(table, order[i] ?? stop, stop), 0);

/** The shortest way through all places, by working up from small sets of places (Held and Karp). */
function exact(table: Table): number {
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
  return Math.min(...best.subarray((full - 1) * n));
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

/** FR-STATS-012: the length of the shortest way through all these places, starting and ending anywhere. */
export function shortestLength(stops: readonly LonLat[]): number {
  const places = [...new Map(stops.map((stop) => [stop.join(), stop])).values()];
  if (places.length < 2) return 0;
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
  return Math.min(...starts.map((order) => lengthOf(table, improve(table, order))));
}

/** FR-STATS-012: the kilometres saved had each member read their books in the shortest order. */
export function savedKilometres(finished: readonly SeasonBook[]): number {
  let saved = 0;
  for (const user of new Set(finished.map((entry) => entry.user.id))) {
    const stops = journeyOf(finished, user).map(stopOf);
    const way = stops.slice(1).reduce((sum, stop, i) => sum + distance(stops[i] ?? stop, stop), 0);
    saved += Math.max(0, way - shortestLength(stops));
  }
  return Math.round(saved);
}
