import { describe, expect, it } from 'vitest';
import { initialOf, photoUrl } from '../../core/avatar.tsx';
import { centred, clampPlacement, coverScale, sourceRect, zoomAt } from './crop.ts';

describe('FR-PROF-002: a photo, or the initial without one', () => {
  it('addresses a photo by its version, so a new photo is fetched anew', () => {
    expect(photoUrl('u1', { u1: 'abc123' })).toBe('/api/photos/u1?v=abc123');
    expect(photoUrl('u2', { u1: 'abc123' })).toBeNull();
  });
  it('takes the first letter of the name, also beyond plain ASCII', () => {
    expect(initialOf('ada')).toBe('A');
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('😀 Joy')).toBe('😀');
    expect(initialOf('')).toBe('?');
  });
});

describe('FR-PROF-002: moving and zooming the photo in its circle', () => {
  // A landscape picture, 2000 x 1000, in a view of 200.
  const [w, h, view] = [2000, 1000, 200];
  it('starts centred, just covering the circle', () => {
    expect(coverScale(w, h, view)).toBe(0.2);
    expect(centred(w, h, view)).toEqual({ zoom: 1, x: -100, y: 0 });
    expect(sourceRect(centred(w, h, view), w, h, view)).toEqual({ sx: 500, sy: 0, side: 1000 });
  });
  it('moves only as far as the picture still fills the circle', () => {
    expect(clampPlacement({ zoom: 1, x: 50, y: 30 }, w, h, view)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(clampPlacement({ zoom: 1, x: -500, y: -30 }, w, h, view)).toEqual({ zoom: 1, x: -200, y: 0 });
    expect(clampPlacement({ zoom: 9, x: 0, y: 0 }, w, h, view).zoom).toBe(4);
    expect(clampPlacement({ zoom: 0.2, x: 0, y: 0 }, w, h, view).zoom).toBe(1);
  });
  it('zooms around the fingers: the point between them stays put', () => {
    const start = centred(w, h, view);
    const zoomed = zoomAt(start, 2, 100, 100, w, h, view);
    expect(zoomed).toEqual({ zoom: 2, x: -300, y: -100 });
    // The picture point under (100, 100) is the same before and after.
    const under = (p: typeof start) => (100 - p.x) / (coverScale(w, h, view) * p.zoom);
    expect(under(zoomed)).toBeCloseTo(under(start));
    expect(sourceRect(zoomed, w, h, view)).toEqual({ sx: 750, sy: 250, side: 500 });
  });
});
