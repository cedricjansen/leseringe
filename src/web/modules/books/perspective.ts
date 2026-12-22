/** FR-BOOK-018: a book's four corners on a photo, and the straight cover made from them. */

/** A place on the photo, from 0 to 1 across and down. */
export type Point = readonly [number, number];
/** Top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point];

export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** The corners at first: a book's shape in the middle of a photo `ratio` times as wide as high. */
export function startQuad(ratio: number): Quad {
  const height = Math.min(0.8, (0.8 * ratio * 3) / 2);
  const width = (height * 2) / 3 / ratio;
  const [l, r, t, b] = [(1 - width) / 2, (1 + width) / 2, (1 - height) / 2, (1 + height) / 2];
  return [[l, t], [r, t], [r, b], [l, b]];
}

/** Every corner turns the same way, clearly: only then can the shape be a book seen at an angle. */
export function isBookShape(quad: Quad): boolean {
  return quad.every(([x, y], i) => {
    const [bx, by] = quad[(i + 1) % 4] ?? [x, y];
    const [cx, cy] = quad[(i + 2) % 4] ?? [x, y];
    return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 0.005;
  });
}

/** The corners with one moved, kept on the photo; unchanged where they would no longer be a book's. */
export function moveCorner(quad: Quad, corner: number, [x, y]: Point): Quad {
  const to: Point = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  const [a, b, c, d] = quad.map((point, i) => (i === corner ? to : point));
  if (!a || !b || !c || !d) return quad;
  const next: Quad = [a, b, c, d];
  return isBookShape(next) ? next : quad;
}

/** Where a place on the straight cover (0 to 1) lies on the photo: the projection of a square onto the corners. */
export function projection([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Quad): (u: number, v: number) => Point {
  const [dx1, dx2, sx] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, sy] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return [((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w, ((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w];
  };
}

/** The part of the photo between the corners as a straight picture, each pixel blended from its four neighbours. */
export function straighten(photo: Pixels, quad: Quad, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  const at = projection(quad);
  const { data } = photo;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [px, py] = at((column + 0.5) / width, (row + 0.5) / height);
      const x = Math.min(photo.width - 1, Math.max(0, px * photo.width - 0.5));
      const y = Math.min(photo.height - 1, Math.max(0, py * photo.height - 0.5));
      const [left, top] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - left, y - top];
      const right = left + 1 < photo.width ? 4 : 0;
      const below = top + 1 < photo.height ? photo.width * 4 : 0;
      const from = (top * photo.width + left) * 4;
      const to = (row * width + column) * 4;
      for (let c = 0; c < 3; c++) {
        const i = from + c;
        out[to + c] =
          ((data[i] ?? 0) * (1 - fx) + (data[i + right] ?? 0) * fx) * (1 - fy) + ((data[i + below] ?? 0) * (1 - fx) + (data[i + below + right] ?? 0) * fx) * fy;
      }
      out[to + 3] = 255;
    }
  }
  return out;
}
