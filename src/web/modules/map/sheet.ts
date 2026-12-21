import { placeOf, type MapPin, type Ring } from './pins.ts';

/** FR-MAP-007: one card in the cluster sheet: a person and their books from that place. */
export interface PersonCard {
  readonly user: MapPin['user'];
  /** Newest first. */
  readonly books: readonly MapPin[];
  readonly finished: number;
  readonly reading: number;
}

const when = (pin: MapPin) => pin.book.finishedAt ?? pin.book.startedAt;

/**
 * FR-MAP-007: the books of a cluster, one card per person: whoever has the most books there
 * first, then whoever read there most recently; the viewer's own card in that order too.
 */
export function personCards(pins: readonly MapPin[]): PersonCard[] {
  const byUser = new Map<string, MapPin[]>();
  for (const pin of pins) byUser.set(pin.user.id, [...(byUser.get(pin.user.id) ?? []), pin]);
  const cards: (PersonCard & { readonly latest: string })[] = [];
  for (const books of byUser.values()) {
    const sorted = [...books].sort((a, b) => when(b).localeCompare(when(a)));
    const [newest] = sorted;
    if (!newest) continue;
    const finished = sorted.filter((pin) => pin.book.status === 'finished').length;
    cards.push({ user: newest.user, books: sorted, finished, reading: sorted.length - finished, latest: when(newest) });
  }
  return cards.sort((a, b) => b.books.length - a.books.length || b.latest.localeCompare(a.latest)).map(({ latest: _latest, ...card }) => card);
}

/** FR-MAP-007: what the sheet's title names: one country, else one ring's continent, else nothing. */
export function sheetPlace(pins: readonly MapPin[]): { readonly country: string } | { readonly ring: Ring } | null {
  const countries = new Set(pins.map((pin) => pin.book.country));
  const country = [...countries][0];
  if (countries.size === 1 && country) return { country };
  const rings = new Set(pins.map((pin) => pin.book.ring));
  const ring = [...rings][0];
  return rings.size === 1 && ring ? { ring } : null;
}

/** FR-MAP-008: a cluster can still be split when its pins are not all at the same place. */
export function canSplit(pins: readonly MapPin[]): boolean {
  return new Set(pins.map((pin) => placeOf(pin).join(','))).size > 1;
}

/** FR-MAP-008: the west-south and east-north corners around the pins. */
export function pinBounds(pins: readonly MapPin[]): [[number, number], [number, number]] {
  const places = pins.map(placeOf);
  const lons = places.map(([lon]) => lon);
  const lats = places.map(([, lat]) => lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}
