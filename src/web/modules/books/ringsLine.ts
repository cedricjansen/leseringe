/**
 * FR-BOARD-012: the way of the pen that ends the timeline: down its line, round to the right, once
 * through each of the five rings, and away to the right in a ribbon that turns over once.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
  /** How thick the line is here. */
  readonly w: number;
}

export interface Stroke {
  readonly kind: 'line' | 'ring';
  readonly points: readonly Point[];
}

export const HEIGHT = 230;
/** The timeline's own line (.tl::before): its middle and thickness. */
export const LINE_X = 7;
export const LINE = 2;
export const RING = 34;
export const THICK = 6.5;
const TOP = 52;
/** In the order the pen writes them, alternating between the upper and the lower row. */
const CENTRES = [
  [45, 42],
  [85, 76],
  [125, 42],
  [165, 76],
  [205, 42],
] as const;

type XY = readonly [number, number];
const smooth = (t: number) => t * t * (3 - 2 * t);
const RAD = Math.PI / 180;

export function ringCentres(width: number): XY[] {
  // The middle of the page's text, a little to the right as the line comes from the left.
  const left = Math.max(22, (width - 16 - 250) / 2 + 10);
  return CENTRES.map(([x, y]) => [x + left, y + TOP] as const);
}

function curve(a: XY, b: XY, c: XY, d: XY, steps: number, thick: (t: number) => number): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    const at = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
    return { x: at(0), y: at(1), w: thick(t) };
  });
}

const onRing = (centre: XY, degrees: number): XY => [centre[0] + RING * Math.cos(degrees * RAD), centre[1] + RING * Math.sin(degrees * RAD)];

const angleOn = (centre: XY, [x, y]: XY): number => Math.atan2(y - centre[1], x - centre[0]) / RAD;

/** Where two neighbouring rings cross, the higher of the two places. */
function upperCrossing(a: XY, b: XY): XY {
  const apart = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const half = Math.sqrt(RING ** 2 - (apart / 2) ** 2) / apart;
  const side = b[0] > a[0] ? 1 : -1;
  return [(a[0] + b[0]) / 2 + side * half * (b[1] - a[1]), (a[1] + b[1]) / 2 - side * half * (b[0] - a[0])];
}

/** The whole way for a page this wide, stroke by stroke. */
export function ringsLine(width: number): Stroke[] {
  const centres = ringCentres(width);
  const strokes: Stroke[] = [];
  const first = centres[0] ?? [0, 0];
  const start: XY = [first[0] - RING, first[1]];
  const down = Array.from({ length: 31 }, (_, i) => ({ x: LINE_X, y: i * 3, w: LINE }));
  const swing = curve([LINE_X, 90], [LINE_X, 205], [start[0], 215], start, 60, (t) => LINE + (THICK - LINE) * smooth(Math.max(0, t * 1.6 - 0.6)));
  strokes.push({ kind: 'line', points: [...down, ...swing.slice(1)] });

  let from = 180;
  let end: XY = start;
  centres.forEach((centre, ring) => {
    const next = centres[ring + 1];
    // The pen changes rings where the two cross, so nothing but the rings themselves is seen.
    const over = next && upperCrossing(centre, next);
    const leave = over ? angleOn(centre, over) : -62;
    const sweep = 360 + ((((leave - from) % 360) + 360) % 360);
    const steps = Math.round(sweep / 3);
    strokes.push({
      kind: 'ring',
      points: Array.from({ length: steps + 1 }, (_, i) => {
        const [x, y] = onRing(centre, from + (sweep * i) / steps);
        return { x, y, w: THICK };
      }),
    });
    end = onRing(centre, leave);
    if (next) from = angleOn(next, end);
  });

  const [x, y] = end;
  const twist = curve([x, y], [x + 42, y + 22], [x + 34, y + 78], [x + 66, y + 66], 34, (t) => 0.8 + (THICK - 0.8) * Math.abs(Math.cos(Math.PI * t)));
  const away = curve([x + 66, y + 66], [x + 88, y + 58], [x + 92, y + 32], [Math.max(width, x + 110), y + 36], 30, (t) => THICK * (1 - t) + 0.4);
  strokes.push({ kind: 'line', points: [...twist, ...away.slice(1)] });
  return strokes;
}

/** The way walked so far: each stroke's points up to a share (0 to 1) of the whole length, the last one cut where the pen is. */
export function writtenUntil(strokes: readonly Stroke[], share: number): Stroke[] {
  const step = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
  const total = strokes.reduce((sum, { points }) => sum + points.slice(1).reduce((s, p, i) => s + step(points[i] ?? p, p), 0), 0);
  let left = total * Math.max(0, Math.min(1, share)) + 1e-6;
  const written: Stroke[] = [];
  for (const stroke of strokes) {
    const [first] = stroke.points;
    if (!first || left <= 0) break;
    const points = [first];
    for (const point of stroke.points.slice(1)) {
      const before = points.at(-1) ?? first;
      const length = step(before, point);
      if (length > left) {
        const t = left / length;
        points.push({ x: before.x + (point.x - before.x) * t, y: before.y + (point.y - before.y) * t, w: before.w + (point.w - before.w) * t });
        left = 0;
        break;
      }
      left -= length;
      points.push(point);
    }
    written.push({ ...stroke, points });
    if (left <= 0) break;
  }
  return written;
}

/** The outline of a line whose thickness changes: along one side and back along the other. */
export function outline(points: readonly Point[]): XY[] {
  const sides = points.map((point, i) => {
    const a = points[i - 1] ?? point;
    const b = points[i + 1] ?? point;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (-(b.y - a.y) / length) * (point.w / 2);
    const ny = ((b.x - a.x) / length) * (point.w / 2);
    return { left: [point.x + nx, point.y + ny] as const, right: [point.x - nx, point.y - ny] as const };
  });
  return [...sides.map((s) => s.left), ...sides.map((s) => s.right).reverse()];
}

/** The pen starts gently, writes evenly and ends gently. */
export const penAt = (time: number): number => {
  const t = Math.max(0, Math.min(1, time));
  return t * 0.45 + 0.55 * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
};
