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
const HOLE = 11;
const HOLE_Y = round(HOLE * ISO);
/** A ring's thickness, and the distance between two rings in a stack. */
const THICK = 5;
const STEP = 8;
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

/** The simulation's step: sixty a second, as the screen draws. */
const FRAME = 1 / 60;
/** Gravity, in the stack's units per second squared (a stack is 60 wide, about 55 points). */
const GRAVITY = 1500;
/** How much of its speed a ring keeps when it bounces off the one below. */
const RESTITUTION = 0.32;
/** Slower than this when landing, a ring stays down. */
const REST_SPEED = 45;
/** The rocking of a tilted ring after it lands: how stiffly it rights itself, and how fast that dies away. */
const STIFFNESS = 260;
const DAMPING = 9;

/**
 * FR-PROF-006: one ring's fall, simulated: gravity speeds it up, a sideways drift carries it onto
 * the stack, it bounces off the ring below losing most of its speed each time, and a tilted ring
 * rocks until it lies flat. Start height, drift and tilt are at random, so no fall is like another.
 * `wobble` above 1 tilts and rocks it more (FR-STATS-013). The result is a list of frames, one per sixtieth of a second, ending at rest.
 */
export function fall(order: number, count: number, random: () => number = Math.random, wobble = 1) {
  const height = 110 + random() * 80;
  let y = -height;
  let vy = 0;
  // Thrown a little sideways: it drifts at one speed until it lands where it rests.
  let x = (random() - 0.5) * 18;
  const landing = Math.sqrt((2 * height) / GRAVITY);
  let vx = -x / landing;
  let angle = (random() - 0.5) * 16 * wobble;
  let spin = (-angle / landing) * (0.4 + random() * 0.3);
  let landed = false;
  const frames: { transform: string; opacity: number }[] = [];
  for (let step = 0; step < 240; step++) {
    const fade = Math.min(1, step / 5);
    frames.push({ transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`, opacity: fade });
    if (landed && y === 0 && Math.abs(vy) < 1e-9 && Math.abs(angle) < 0.05 && Math.abs(spin) < 1) break;
    vy += GRAVITY * FRAME;
    y += vy * FRAME;
    x = landed ? 0 : x + vx * FRAME;
    if (landed) {
      // On the stack: rocking, damped, back to flat.
      spin += (-STIFFNESS * angle - DAMPING * spin) * FRAME;
    }
    angle += spin * FRAME;
    if (y >= 0) {
      // It hits the ring below: bounces back up with part of its speed, or stays down.
      y = 0;
      x = 0;
      vx = 0;
      if (!landed) spin += (random() - 0.5) * 60 * wobble;
      landed = true;
      vy = vy * RESTITUTION > REST_SPEED ? -vy * RESTITUTION : 0;
    }
  }
  frames.push({ transform: 'translate(0.00px, 0.00px) rotate(0.00deg)', opacity: 1 });
  // However many rings, all have started falling within about one and a half seconds.
  const gap = Math.min(110, 1500 / Math.max(1, count));
  return {
    delay: Math.round(order * gap + random() * 60),
    duration: Math.round(frames.length * FRAME * 1000),
    keyframes: frames,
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
