/**
 * FR-PROF-002: placing a photo in its circle. The picture covers a square view; `x` and `y`
 * are where its top left corner sits in the view, in view pixels; `zoom` 1 just covers it.
 */
export interface Placement {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export const MAX_ZOOM = 4;
/** The side of the square sent to the server; it makes the final photo from it. */
export const OUTPUT_SIDE = 640;

/** The scale at which the picture just covers a view of side `view`. */
export function coverScale(width: number, height: number, view: number): number {
  return view / Math.min(width, height);
}

/** Keeps the picture covering the whole view: no empty edge may show in the circle. */
export function clampPlacement(p: Placement, width: number, height: number, view: number): Placement {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, p.zoom));
  const scale = coverScale(width, height, view) * zoom;
  const clamp = (value: number, size: number) => Math.min(0, Math.max(view - size * scale, value));
  return { zoom, x: clamp(p.x, width), y: clamp(p.y, height) };
}

/** The picture centred, just covering the view. */
export function centred(width: number, height: number, view: number): Placement {
  const scale = coverScale(width, height, view);
  return { zoom: 1, x: (view - width * scale) / 2, y: (view - height * scale) / 2 };
}

/** Zooms to `zoom` keeping the point (px, py) of the view where it is, e.g. between two fingers. */
export function zoomAt(p: Placement, zoom: number, px: number, py: number, width: number, height: number, view: number): Placement {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const ratio = next / p.zoom;
  return clampPlacement({ zoom: next, x: px - (px - p.x) * ratio, y: py - (py - p.y) * ratio }, width, height, view);
}

/** The part of the picture inside the view, in picture pixels. */
export function sourceRect(p: Placement, width: number, height: number, view: number): { sx: number; sy: number; side: number } {
  const scale = coverScale(width, height, view) * p.zoom;
  // `0 - x` rather than `-x`: no -0 when the picture sits at the edge.
  return { sx: (0 - p.x) / scale, sy: (0 - p.y) / scale, side: view / scale };
}
