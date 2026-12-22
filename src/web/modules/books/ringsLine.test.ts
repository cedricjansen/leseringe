import { describe, expect, it } from 'vitest';
import { LINE, LINE_X, outline, penAt, RING, ringCentres, ringsLine, writtenUntil } from './ringsLine.ts';

const WIDTHS = [304, 359, 377, 414, 584];

describe('FR-BOARD-012: the line that writes the five rings', () => {
  it('starts as the timeline\u2019s line and leaves at the right edge', () => {
    for (const width of WIDTHS) {
      const strokes = ringsLine(width);
      expect(strokes[0]?.points[0]).toEqual({ x: LINE_X, y: 0, w: LINE });
      expect(strokes.at(-1)?.points.at(-1)?.x).toBeGreaterThanOrEqual(width);
    }
  });

  it('is one stroke without jumps, and turns sharply only where two rings cross', () => {
    for (const width of WIDTHS) {
      const strokes = ringsLine(width);
      // Nothing joins the rings but the rings themselves: no lines crossing between them.
      expect(strokes.map((s) => s.kind)).toEqual(['line', 'ring', 'ring', 'ring', 'ring', 'ring', 'line']);
      strokes.forEach(({ points }, i) => {
        const last = strokes[i - 1]?.points.at(-1);
        if (last) expect(Math.hypot((points[0]?.x ?? 0) - last.x, (points[0]?.y ?? 0) - last.y)).toBeLessThan(0.01);
        points.slice(1, -1).forEach((p, k) => {
          const before = points[k] ?? p;
          const after = points[k + 2] ?? p;
          expect(Math.hypot(p.x - before.x, p.y - before.y)).toBeLessThan(width / 10);
          const turn = Math.atan2(after.y - p.y, after.x - p.x) - Math.atan2(p.y - before.y, p.x - before.x);
          expect(Math.cos(turn)).toBeGreaterThan(0.9);
        });
      });
    }
  });

  it('goes all the way round each of the five rings, which fit the page', () => {
    for (const width of WIDTHS) {
      const rings = ringsLine(width).filter((s) => s.kind === 'ring');
      const centres = ringCentres(width);
      expect(rings).toHaveLength(5);
      rings.forEach(({ points }, i) => {
        const [x = 0, y = 0] = centres[i] ?? [];
        for (const p of points) expect(Math.hypot(p.x - x, p.y - y)).toBeCloseTo(RING);
        expect(points.length).toBeGreaterThanOrEqual(120);
        expect(x - RING).toBeGreaterThan(LINE_X);
        expect(x + RING).toBeLessThan(width);
      });
    }
  });

  it('is written from start to end', () => {
    const strokes = ringsLine(377);
    expect(writtenUntil(strokes, 0)).toHaveLength(1);
    expect(writtenUntil(strokes, 0.5).length).toBeGreaterThan(2);
    expect(writtenUntil(strokes, 1)).toEqual(strokes);
    expect([penAt(0), penAt(1), penAt(2)]).toEqual([0, 1, 1]);
    for (let t = 0; t < 1; t += 0.05) expect(penAt(t + 0.05)).toBeGreaterThan(penAt(t));
    expect(outline(strokes[0]?.points ?? []).flat().every(Number.isFinite)).toBe(true);
  });
});
