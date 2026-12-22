import type { Book, Profile } from './types.ts';

/** What a finish means: nothing new for the rings, a new ring, or a milestone (FR-BOARD-008). */
export type Moment = 'full' | 'new' | 'first' | 'third' | 'all';

/** FR-PROF-005: how big the moment is, read from the profile that already holds the finished book. */
export function momentOf(profile: Pick<Profile, 'finished' | 'rings'>, book: Pick<Book, 'ring'>): Moment {
  if (profile.finished.filter((b) => b.ring === book.ring).length > 1) return 'full';
  if (profile.rings.length === 1) return 'first';
  if (profile.rings.length === 3) return 'third';
  return profile.rings.length === 5 ? 'all' : 'new';
}

/** One piece of confetti, a sheet of paper, or a spark. Sizes in px, times in seconds. */
export interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  life: number;
  readonly gravity: number;
  readonly drag: number;
  readonly sway: number;
  readonly spin: number;
  readonly size: number;
  readonly phase: number;
  readonly colour: string;
  readonly shape: 'paper' | 'page' | 'spark';
}

export interface Burst {
  readonly count: number;
  readonly colours: readonly string[];
  readonly shape?: Bit['shape'];
  /** The middle direction, in radians: up unless said otherwise. */
  readonly towards?: number;
  /** How wide it opens, in radians. */
  readonly fan?: number;
  readonly speed?: number;
  readonly gravity?: number;
  readonly size?: number;
  readonly life?: number;
}

const UP = -Math.PI / 2;

export function burst(x: number, y: number, how: Burst, random: () => number = Math.random): Bit[] {
  const { count, colours, shape = 'paper', towards = UP, fan = 2.4, speed = 460, gravity = 720, size = 8, life = 1.5 } = how;
  return Array.from({ length: count }, (_, i) => {
    const angle = towards + (random() - 0.5) * fan;
    const v = speed * (0.4 + random() * 0.7);
    return {
      x,
      y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v,
      turn: random() * 6,
      life: life * (0.65 + random() * 0.5),
      gravity,
      drag: shape === 'spark' ? 2.4 : 1.5,
      sway: shape === 'spark' ? 0 : 34,
      spin: (random() - 0.5) * 10,
      size: size * (0.65 + random() * 0.6),
      phase: random() * 6,
      colour: colours[i % Math.max(1, colours.length)] ?? '#fff',
      shape,
    };
  });
}

/** Moves the pieces on by `dt` seconds and drops those that are over. */
export function advance(bits: readonly Bit[], dt: number): Bit[] {
  const left: Bit[] = [];
  for (const bit of bits) {
    bit.life -= dt;
    if (bit.life <= 0) continue;
    const slower = Math.max(0, 1 - bit.drag * dt);
    bit.vx *= slower;
    bit.vy = bit.vy * slower + bit.gravity * dt;
    bit.x += (bit.vx + Math.sin(bit.life * 7 + bit.phase) * bit.sway) * dt;
    bit.y += bit.vy * dt;
    bit.turn += bit.spin * dt;
    left.push(bit);
  }
  return left;
}

/** The pieces on a canvas over the page; it only draws while there are any. */
export function confettiOn(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d');
  let bits: Bit[] = [];
  let frame = 0;
  let last = 0;
  const draw = (now: number) => {
    if (!pen) return;
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    bits = advance(bits, dt);
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(window.innerWidth * scale);
    const height = Math.round(window.innerHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, width, height);
    for (const bit of bits) {
      const cos = Math.cos(bit.turn) * scale;
      const sin = Math.sin(bit.turn) * scale;
      // Paper tumbles: seen from its edge it is thin.
      const flat = bit.shape === 'spark' ? 1 : Math.cos(bit.life * 8 + bit.phase);
      pen.setTransform(cos, sin, -sin * flat, cos * flat, bit.x * scale, bit.y * scale);
      pen.globalAlpha = Math.min(1, bit.life * 2.5);
      pen.fillStyle = bit.colour;
      if (bit.shape === 'spark') {
        pen.beginPath();
        pen.arc(0, 0, bit.size / 2, 0, Math.PI * 2);
        pen.fill();
      } else {
        const tall = bit.shape === 'page' ? 1.4 : 1.6;
        pen.fillRect(-bit.size / 2, (-bit.size * tall) / 2, bit.size, bit.size * tall);
      }
    }
    pen.globalAlpha = 1;
    frame = bits.length > 0 ? requestAnimationFrame(draw) : 0;
  };
  return {
    throw: (x: number, y: number, how: Burst) => {
      bits.push(...burst(x, y, how));
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    },
    busy: () => bits.length > 0,
    stop: () => {
      cancelAnimationFrame(frame);
      frame = 0;
      bits = [];
      pen?.setTransform(1, 0, 0, 1, 0, 0);
      pen?.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
