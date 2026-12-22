import points from './data/points.json';

/** FR-RING-001: the rings, in the order the app shows them. */
export const RINGS = ['europe', 'asia', 'africa', 'oceania', 'americas'] as const;
export type Ring = (typeof RINGS)[number];

/** FR-MAP-002: a book on the map, with its reader. */
export interface MapPin {
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: {
    readonly id: string;
    readonly title: string;
    readonly author: string | null;
    readonly coverUrl: string | null;
    readonly ring: Ring;
    readonly country: string | null;
    readonly status: 'started' | 'finished';
    readonly startedAt: string;
    readonly finishedAt: string | null;
    readonly isbn?: string | null;
    readonly pages?: number | null;
  };
  /** FR-MAP-006: where the reader put the pin; null for its automatic place. */
  readonly pin: LonLat | null;
}

export type LonLat = readonly [number, number];

/** A country's outline as the server gives it: polygons, each an outer ring and its holes. */
export type Border = readonly (readonly (readonly LonLat[])[])[];

/** Whether a point lies in a ring (even-odd rule). */
function inRing(ring: readonly LonLat[], [lon, lat]: LonLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] ?? [0, 0];
    const [xj, yj] = ring[j] ?? [0, 0];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** FR-MAP-006: whether a place lies inside a country's outline (the server checks the same). */
export function insideBorder(border: Border, at: LonLat): boolean {
  return border.some(([outer, ...holes]) => outer !== undefined && inRing(outer, at) && !holes.some((hole) => inRing(hole, at)));
}

/** The west-south and east-north corners around an outline. */
export function borderBounds(border: Border): [[number, number], [number, number]] {
  const points = border.flatMap(([outer]) => outer ?? []);
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

/** Where a book's pin sits: where its reader put it, else its automatic place. */
export function placeOf(pin: Pick<MapPin, 'book' | 'pin'>): LonLat {
  return pin.pin ?? pinPosition(pin.book);
}

/** A pin as a map point (GeoJSON). */
export interface PinFeature {
  readonly type: 'Feature';
  readonly id: number;
  readonly properties: { readonly book: string; readonly ring: Ring; readonly done: 0 | 1 };
  readonly geometry: { readonly type: 'Point'; readonly coordinates: [number, number] };
}

/** FR-MAP-005: without a country, a book's pin sits in the middle of its ring's continent. */
export const RING_CENTRES: Readonly<Record<Ring, LonLat>> = {
  europe: [15, 50],
  asia: [95, 40],
  africa: [20, 5],
  oceania: [134, -25],
  americas: [-74, 4],
};

/** Countries on two continents: the pin sits in the part that belongs to the book's ring. */
const IN_RING: Readonly<Record<string, LonLat>> = {
  'europe:RU': [37.62, 55.75],
  'asia:RU': [99, 61],
  'europe:TR': [28.98, 41.01],
  'europe:KZ': [51.9, 47.1],
};
/** Too small for the label data. */
const EXTRA_POINTS: Readonly<Record<string, LonLat>> = { GI: [-5.35, 36.14] };
const POINTS = points as unknown as Readonly<Record<string, LonLat>>;

/** A stable number from a text (FNV-1a), so a pin keeps its place. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Pins of one place spread this far (degrees), so zooming in splits them (FR-MAP-004). */
const SPREAD = 0.6;

/** Where a book's country is on the map, or the middle of its ring's continent without one (FR-MAP-005). */
export function bookPlace(book: Pick<MapPin['book'], 'ring' | 'country'>): LonLat {
  const country = book.country ?? '';
  return IN_RING[`${book.ring}:${country}`] ?? POINTS[country] ?? EXTRA_POINTS[country] ?? RING_CENTRES[book.ring];
}

/** Where a book's pin sits: its country, else its continent, nudged a little by the book. */
export function pinPosition(book: Pick<MapPin['book'], 'id' | 'ring' | 'country'>): LonLat {
  const [lon, lat] = bookPlace(book);
  const h = hash(book.id);
  const angle = ((h % 3600) / 3600) * 2 * Math.PI;
  const distance = SPREAD * Math.sqrt(((h >>> 12) % 1000) / 1000);
  return [lon + distance * Math.cos(angle), lat + distance * Math.sin(angle)];
}

/**
 * FR-MAP-001: the ring each country is tinted in. A country in two rings takes the first in ring
 * order (Russia, Turkey and the Caucasus: Europe), except Kazakhstan, which is mostly in Asia.
 */
export function tintRings(countries: Readonly<Record<Ring, readonly string[]>>): Record<string, Ring> {
  const tint: Record<string, Ring> = {};
  for (const ring of RINGS) for (const country of countries[ring]) tint[country] ??= ring;
  if (tint['KZ']) tint['KZ'] = 'asia';
  return tint;
}

/** The pins as map points; finished books are `done`. */
export function pinFeatures(pins: readonly MapPin[]): { type: 'FeatureCollection'; features: PinFeature[] } {
  return {
    type: 'FeatureCollection',
    features: pins.map((pin) => ({
      type: 'Feature',
      id: hash(pin.book.id),
      properties: { book: pin.book.id, ring: pin.book.ring, done: pin.book.status === 'finished' ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [...placeOf(pin)] as [number, number] },
    })),
  };
}

/** FR-MAP-004: per ring, how many books a cluster holds (filled in by the map's clustering). */
export const CLUSTER_PROPERTIES = Object.fromEntries(
  RINGS.map((ring) => [ring, ['+', ['case', ['==', ['get', 'ring'], ring], 1, 0]]]),
) as Record<Ring, unknown>;

/** FR-MAP-004: the slices of a cluster's ring of colours, in ring order, as parts of the circle. */
export function clusterSlices(counts: Readonly<Partial<Record<Ring, number>>>): { ring: Ring; start: number; length: number }[] {
  const total = RINGS.reduce((sum, ring) => sum + (counts[ring] ?? 0), 0);
  if (total === 0) return [];
  const slices: { ring: Ring; start: number; length: number }[] = [];
  let start = 0;
  for (const ring of RINGS) {
    const length = (counts[ring] ?? 0) / total;
    if (length > 0) slices.push({ ring, start, length });
    start += length;
  }
  return slices;
}
