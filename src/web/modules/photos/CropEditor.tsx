import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { centred, clampPlacement, MAX_ZOOM, OUTPUT_SIDE, sourceRect, zoomAt, type Placement } from './crop.ts';

/** The view's side in CSS pixels. */
const VIEW = 260;

/** Draws the chosen part of a picture into a square canvas of `side` pixels. */
function draw(canvas: HTMLCanvasElement, image: ImageBitmap, p: Placement, side: number): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { sx, sy, side: size } = sourceRect(p, image.width, image.height, VIEW);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, side, side);
  context.drawImage(image, sx, sy, size, size, 0, 0, side, side);
}

/** The chosen square as a JPEG, ready to send. */
export function cropToBlob(image: ImageBitmap, p: Placement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_SIDE;
  canvas.height = OUTPUT_SIDE;
  draw(canvas, image, p, OUTPUT_SIDE);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Not encoded.'))), 'image/jpeg', 0.9));
}

/**
 * FR-PROF-002: move the picture with a finger, zoom with two (or the slider); the circle shows
 * what the photo will be.
 */
export function CropEditor({ image, busy, onDone }: { readonly image: ImageBitmap; readonly busy: boolean; readonly onDone: (placement: Placement) => void }) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [placement, setPlacement] = useState<Placement>(() => centred(image.width, image.height, VIEW));
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    element.width = Math.round(VIEW * ratio);
    element.height = Math.round(VIEW * ratio);
    draw(element, image, placement, element.width);
  }, [image, placement]);

  const at = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) * VIEW) / box.width, y: ((event.clientY - box.top) * VIEW) / box.height };
  };

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, at(event));
  };

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = at(event);
    const others = [...pointers.current.entries()].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    pointers.current.set(event.pointerId, now);
    const other = others[0];
    setPlacement((p) => {
      if (other) {
        // Two fingers: zoom around the point between them.
        const was = Math.hypot(before.x - other.x, before.y - other.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        if (was < 1) return p;
        return zoomAt(p, (p.zoom * is) / was, (now.x + other.x) / 2, (now.y + other.y) / 2, image.width, image.height, VIEW);
      }
      return clampPlacement({ ...p, x: p.x + now.x - before.x, y: p.y + now.y - before.y }, image.width, image.height, VIEW);
    });
  };

  const up = (event: PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(event.pointerId);
  };

  return (
    <div className="crop">
      <p className="sub">{t('photos.cropHint')}</p>
      <div className="crop-view">
        <canvas
          ref={canvas}
          className="crop-canvas"
          role="img"
          aria-label={t('photos.cropLabel')}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        <div className="crop-ring" aria-hidden="true" />
      </div>
      <label className="crop-zoom">
        <span>{t('photos.zoom')}</span>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={placement.zoom}
          onChange={(event) => setPlacement((p) => zoomAt(p, Number(event.target.value), VIEW / 2, VIEW / 2, image.width, image.height, VIEW))}
        />
      </label>
      <button type="button" className="primary" disabled={busy} onClick={() => onDone(placement)}>
        {busy ? t('photos.saving') : t('photos.use')}
      </button>
    </div>
  );
}
