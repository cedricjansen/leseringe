/**
 * FR-BOOK-017: how the page dial moves. Dragged slowly, it goes page by page; the faster the
 * finger, the more pages pass under it; let go in motion, it coasts and settles on a whole page.
 */
export const MIN_PAGES = 1;
export const MAX_PAGES = 20_000;
/** Where the untouched dial rests; nothing is entered until it is moved. */
export const REST_PAGES = 300;
/** Points between two pages. */
export const PAGE_WIDTH = 9;

/** Finger speed (points per millisecond) up to which one page is one page. */
const SLOW = 0.35;
/** The most a fast finger is multiplied by. */
const FASTEST = 8;
/** How quickly the measured speed follows the finger (ms), so one uneven touch event does not count. */
const SMOOTH_MS = 40;
/** How quickly coasting dies away (ms), and the speed below which it stops (pages per ms). */
const COAST_MS = 320;
const STOP_SPEED = 0.004;
/** Held still this long before letting go, the dial does not coast. */
const HELD_MS = 80;

export interface Dial {
  /** The page under the mark; between whole pages while moving. */
  readonly at: number;
  /** Pages per millisecond. */
  readonly speed: number;
  /** The finger's smoothed speed, points per millisecond. */
  readonly finger: number;
}

const clamp = (at: number) => Math.min(MAX_PAGES, Math.max(MIN_PAGES, at));

export const restingAt = (at: number): Dial => ({ at: clamp(at), speed: 0, finger: 0 });

/** The finger moved by `dx` points (left is negative, towards more pages) within `ms`. */
export function drag(dial: Dial, dx: number, ms: number): Dial {
  const time = Math.max(1, ms);
  const keep = Math.exp(-time / SMOOTH_MS);
  const finger = keep * dial.finger + (1 - keep) * Math.abs(dx / time);
  const gain = 1 + Math.min(FASTEST - 1, Math.max(0, finger - SLOW) * 5);
  const pages = (-dx / PAGE_WIDTH) * gain;
  return { at: clamp(dial.at + pages), speed: keep * dial.speed + (1 - keep) * (pages / time), finger };
}

/** Let go `ms` after the last move: coasting, or still when it was held. */
export const release = (dial: Dial, ms: number): Dial => ({ ...dial, finger: 0, speed: ms > HELD_MS ? 0 : dial.speed });

/** One frame of coasting; at rest it stands on a whole page. */
export function coast(dial: Dial, ms: number): { readonly dial: Dial; readonly resting: boolean } {
  const speed = dial.speed * Math.exp(-ms / COAST_MS);
  if (Math.abs(speed) > STOP_SPEED) {
    const at = clamp(dial.at + speed * ms);
    if (at !== MIN_PAGES && at !== MAX_PAGES) return { dial: { ...dial, at, speed }, resting: false };
    return { dial: restingAt(at), resting: true };
  }
  const whole = Math.round(dial.at);
  const left = whole - dial.at;
  if (Math.abs(left) < 0.02) return { dial: restingAt(whole), resting: true };
  return { dial: { ...dial, at: dial.at + left * 0.3, speed: 0 }, resting: false };
}

/** What was typed, digits only; null when nothing useful is left. */
export function typedPages(text: string): number | null {
  const digits = text.replace(/\D/gu, '').replace(/^0+/u, '');
  return digits ? Math.min(MAX_PAGES, Number(digits)) : null;
}
