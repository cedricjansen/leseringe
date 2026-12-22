import { describe, expect, it } from 'vitest';
import { isBookShape, moveCorner, projection, startQuad, straighten, type Pixels, type Quad } from './perspective.ts';

const TILTED: Quad = [[0.2, 0.1], [0.8, 0.2], [0.7, 0.9], [0.1, 0.7]];

describe('FR-BOOK-018: a book on a photo made straight', () => {
  it('starts with a cover\'s shape (2:3) inside the photo, wide or high', () => {
    for (const ratio of [0.5, 0.75, 1, 1.78]) {
      const [[l, t], [r], [, b]] = startQuad(ratio);
      expect(((r - l) * ratio) / (b - t)).toBeCloseTo(2 / 3);
      expect(Math.min(l, t, 1 - r, 1 - b)).toBeGreaterThan(0.05);
    }
  });

  it('puts the cover\'s corners on the corners set, and straight lines on straight lines', () => {
    const at = projection(TILTED);
    const corners = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
    corners.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(TILTED[i]?.[0] ?? -1);
      expect(y).toBeCloseTo(TILTED[i]?.[1] ?? -1);
    });
    const [[ax, ay], [bx, by], [cx, cy]] = [at(0, 0.5), at(0.3, 0.5), at(1, 0.5)];
    expect((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)).toBeCloseTo(0);
  });

  it('keeps corners on the photo and refuses shapes no book has', () => {
    expect(moveCorner(TILTED, 0, [-1, 0.05])[0]).toEqual([0, 0.05]);
    // Past the opposite side, or folded inwards: it stays where it was.
    expect(moveCorner(TILTED, 0, [0.9, 0.95])).toBe(TILTED);
    expect(moveCorner(TILTED, 1, [0.3, 0.6])).toBe(TILTED);
    expect(isBookShape([[0.8, 0.1], [0.2, 0.1], [0.2, 0.9], [0.8, 0.9]])).toBe(false);
  });

  it('takes only what lies between the corners', () => {
    // Left half red, right half blue; the corners frame a part of each.
    const photo: Pixels = { width: 40, height: 20, data: new Uint8ClampedArray(40 * 20 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) % 40 < 20 ? (i % 4 === 0 ? 200 : 0) : i % 4 === 2 ? 200 : 0)) };
    const out = straighten(photo, [[0.25, 0.1], [0.75, 0.1], [0.75, 0.9], [0.25, 0.9]], 4, 6);
    expect([...out.slice(0, 4)]).toEqual([200, 0, 0, 255]);
    expect([...out.slice(12, 16)]).toEqual([0, 0, 200, 255]);
    expect(out).toHaveLength(4 * 6 * 4);
  });
});
