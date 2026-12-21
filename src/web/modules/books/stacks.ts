/**
 * FR-PROF-006: the group's season as stacks of rings in true isometric view: a flat circle shows
 * as an ellipse 1/√3 as tall as wide, and upright edges keep their length. Clean faces, no
 * outlines or highlights. Shapes are in the stack's own units; one stack is WIDTH wide.
 */

/** The most rings a stack shows; past it each ring stands for a share. */
export const MAX_RINGS = 12;
export const WIDTH = 60;
const X = WIDTH / 2;
const R = 25;
/** Isometric: a circle's height is its width divided by √3. */
const ISO = 1 / Math.sqrt(3);
const RY = round(R * ISO);
const HOLE = 10;
const HOLE_Y = round(HOLE * ISO);
/** A ring's thickness, and the distance between two rings in a stack. */
const THICK = 8;
const STEP = 12;
/** Where the lowest ring's top lies, and how far down the drawing goes. */
export const BOTTOM = 160;
export const FLOOR = 186;
/** Stacks are drawn at least this many rings tall, so a short season does not look squashed. */
const MIN_ROOM = 5;

/** How many books one ring stands for, so that no stack is taller than MAX_RINGS. */
export function booksPerRing(counts: readonly number[]): number {
  return Math.max(1, Math.ceil(Math.max(0, ...counts) / MAX_RINGS));
}

/** How many rings a ring's books make: any book at all shows at least one. */
export function ringsFor(books: number, per: number): number {
  return books <= 0 ? 0 : Math.max(1, Math.round(books / per));
}

/** The top of the drawing: room for the tallest stack, the same for all so their bottoms line up. */
export function chartTop(tallest: number): number {
  return BOTTOM - (Math.max(tallest, MIN_ROOM) - 1) * STEP - RY - 4;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const ellipse = (cy: number, a: number, b: number) => `M${X - a} ${cy} a${a} ${b} 0 1 0 ${2 * a} 0 a${a} ${b} 0 1 0 ${-2 * a} 0 Z`;

/** The shapes of the ring at a level (0 = lowest): its rounded edge, its top with the hole, and the inner wall seen through it. */
export function ringShapes(level: number) {
  const cy = BOTTOM - level * STEP;
  return {
    edge: `M${X - R} ${cy} V${cy + THICK} A${R} ${RY} 0 0 0 ${X + R} ${cy + THICK} V${cy} A${R} ${RY} 0 0 1 ${X - R} ${cy} Z`,
    top: `${ellipse(cy, R, RY)} ${ellipse(cy, HOLE, HOLE_Y)}`,
    hole: ellipse(cy, HOLE, HOLE_Y),
  };
}

/** The soft shadow under a stack, an isometric circle on the ground. */
export const SHADOW = { cx: X, cy: BOTTOM + THICK + 2, rx: R + 3, ry: round((R + 3) * ISO) };

/**
 * FR-PROF-006: one ring's fall, a little different every time: it speeds up as it falls, lands and
 * bounces lower each time, with a slight tilt, a sideways wobble and timing at random. No cartoon
 * squash: the rings stay rigid.
 */
export function fall(order: number, count: number, random: () => number = Math.random) {
  const height = 110 + random() * 70;
  const drift = (random() - 0.5) * 12;
  const tilt = (random() - 0.5) * 10;
  const bounce = 3 + random() * 4;
  // However many rings, all have landed within about two seconds.
  const gap = Math.min(110, 1500 / Math.max(1, count));
  const gravity = 'cubic-bezier(0.55, 0, 1, 0.45)';
  const rise = 'cubic-bezier(0, 0.55, 0.45, 1)';
  return {
    delay: Math.round(order * gap + random() * 60),
    duration: Math.round(700 + random() * 260),
    keyframes: [
      { offset: 0, transform: `translate(${drift}px, ${-height}px) rotate(${tilt}deg)`, opacity: 0, easing: gravity },
      { offset: 0.1, opacity: 1 },
      { offset: 0.6, transform: `translate(0px, 0px) rotate(${tilt * 0.2}deg)`, easing: rise },
      { offset: 0.76, transform: `translate(0px, ${-bounce}px) rotate(${-tilt * 0.08}deg)`, easing: gravity },
      { offset: 0.88, transform: 'translate(0px, 0px) rotate(0deg)', easing: rise },
      { offset: 0.94, transform: `translate(0px, ${-bounce * 0.3}px) rotate(0deg)`, easing: gravity },
      { offset: 1, transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
    ],
  };
}

/** How far a ring may lie off the middle of its stack, left or right. */
export const MAX_OFFSET = 6;

/**
 * FR-PROF-006: where each ring of a stack comes to rest, left or right of the middle: each a little
 * off the one below it, at random, so the stacks lean playfully and differently every time.
 */
export function restOffsets(count: number, random: () => number = Math.random): number[] {
  const offsets: number[] = [];
  let x = 0;
  for (let i = 0; i < count; i++) {
    x = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, x + (random() - 0.5) * 7));
    offsets.push(Math.round(x * 10) / 10);
  }
  return offsets;
}
