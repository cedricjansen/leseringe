import data from './data/things.json';

/** A drawing in short: r(ectangle), c(ircle), e(llipse), p(ath), l(ine), g(roup); see data/README.md. */
export type Shape = readonly (string | number | readonly Shape[])[];

/** FR-STATS-007: a thing to compare the pile with: its real height, and a drawing 100 units tall. */
export interface Thing {
  readonly key: string;
  readonly cm: number;
  /** The drawing's width, in the same units as its height of 100. */
  readonly width: number;
  readonly shapes: readonly Shape[];
}

export const THINGS = data as unknown as readonly Thing[];

/** A book: about 14 cm wide, and half a tenth of a millimetre thick for each page. */
export const BOOK_WIDTH = 14;
export const CM_PER_PAGE = 0.005;

/** FR-STATS-013: how tall a book is that stands upright, and how often the tower stands them up. */
export const BOOK_HEIGHT = 21;
export const STANDS_UP = 0.2;
/** How many funny notices there are for it, in turn. */
export const NOTICES = 3;

/** At most this much taller or shorter. */
const NEAR = 1.4;
const ENOUGH = 8;

/** FR-STATS-007: the things of about this height: the nearest ones if there are plenty, never more than 40% off. */
export function thingsNear(cm: number): readonly Thing[] {
  const within = (factor: number) => THINGS.filter((thing) => thing.cm <= cm * factor && thing.cm >= cm / factor);
  for (const factor of [1.25, NEAR]) {
    const found = within(factor);
    if (found.length >= ENOUGH || (factor === NEAR && found.length > 0)) return found;
  }
  // Lower than a lentil or higher than a church: whatever comes nearest.
  return [...THINGS].sort((a, b) => Math.abs(Math.log(a.cm / cm)) - Math.abs(Math.log(b.cm / cm))).slice(0, 5);
}

/** FR-STATS-007: one of them at random, none of the last four while there is another. */
export function pickThing(cm: number, recent: readonly string[], random: () => number = Math.random): Thing | null {
  const near = thingsNear(cm);
  const last = recent.slice(-Math.min(4, near.length - 1));
  const fresh = near.length > 1 ? near.filter((thing) => !last.includes(thing.key)) : near;
  return fresh[Math.floor(random() * fresh.length)] ?? null;
}

/** The room of the drawing, in points. */
export const ROOM = { width: 136, height: 210 };
const GAP = 6;
/** The widest a book is drawn. */
const WIDEST = 100;
/** Up to this height the thing always drops on top: beside so flat a pile it would only look lost. */
const LOW = 10;

/**
 * FR-STATS-007: how many points a centimetre is, for books and thing alike, upwards and sideways,
 * and whether the thing stands beside the pile or, where it does not fit there, on top of it.
 */
export function scene(cm: number, thing: Thing): { readonly scale: number; readonly onTop: boolean } {
  const wide = (thing.cm * thing.width) / 100;
  const beside = Math.min(WIDEST / BOOK_WIDTH, ROOM.height / Math.max(cm, thing.cm), (ROOM.width - GAP) / (BOOK_WIDTH + wide));
  const above = Math.min(WIDEST / BOOK_WIDTH, ROOM.height / (cm + thing.cm), ROOM.width / Math.max(BOOK_WIDTH, wide));
  const onTop = cm <= LOW || above > beside * 1.25;
  return { scale: onTop ? above : beside, onTop };
}
