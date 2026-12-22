import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { moveCorner, startQuad, straighten, type Point, type Quad } from './perspective.ts';

/** The photo's longest side while working on it: plenty for a cover, light for a phone. */
const WORK_SIDE = 1600;
const SMALL_SIDE = 320;
/** The view's largest size in CSS pixels. */
const VIEW_WIDTH = 300;
const VIEW_HEIGHT = 380;
/** Of the screen's height, so that "Use photo" shows below it on a small phone too. */
const VIEW_SHARE = 0.44;
/** The cover sent to the server, which makes the final one from it. */
const OUT_WIDTH = 600;
const OUT_HEIGHT = 900;
const PREVIEW_WIDTH = 156;
const PREVIEW_HEIGHT = 234;
const KEYS: Readonly<Record<string, Point>> = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] };

/** The photo's pixels, its longest side at most `side`. */
export function pixelsOf(image: ImageBitmap, side: number): ImageData {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function show(canvas: HTMLCanvasElement | null, picture: ImageData): void {
  if (!canvas) return;
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext('2d')?.putImageData(picture, 0, 0);
}

/** The straightened cover as a JPEG, ready to send. */
function coverOf(photo: ImageData, quad: Quad): Promise<Blob> {
  const canvas = document.createElement('canvas');
  show(canvas, new ImageData(straighten(photo, quad, OUT_WIDTH, OUT_HEIGHT), OUT_WIDTH, OUT_HEIGHT));
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Not encoded.'))), 'image/jpeg', 0.9));
}

/** FR-BOOK-018: pull the four corners onto the book; a small cover shows the straightened result. */
export function CornerEditor({ image, busy, onDone }: { readonly image: ImageBitmap; readonly busy: boolean; readonly onDone: (cover: Promise<Blob>) => void }) {
  const { t } = useI18n();
  const [photo] = useState(() => pixelsOf(image, WORK_SIDE));
  const [small] = useState(() => pixelsOf(image, SMALL_SIDE));
  const [quad, setQuad] = useState<Quad>(() => startQuad(image.width / image.height));
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  /** From the finger to the corner's middle, so a corner does not jump when taken. */
  const grip = useRef<Point>([0, 0]);

  const [viewHeight] = useState(() => Math.min(VIEW_HEIGHT, window.innerHeight * VIEW_SHARE));
  const scale = Math.min(VIEW_WIDTH / image.width, viewHeight / image.height);
  const [width, height] = [Math.round(image.width * scale), Math.round(image.height * scale)];

  useEffect(() => show(canvas.current, photo), [photo]);
  useEffect(() => show(preview.current, new ImageData(straighten(small, quad, PREVIEW_WIDTH, PREVIEW_HEIGHT), PREVIEW_WIDTH, PREVIEW_HEIGHT)), [small, quad]);

  const place = (event: PointerEvent): Point => {
    const box = view.current?.getBoundingClientRect();
    return box ? [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] : [0, 0];
  };
  const take = (event: PointerEvent<HTMLButtonElement>, [x, y]: Point) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const [px, py] = place(event);
    grip.current = [x - px, y - py];
  };
  const pull = (event: PointerEvent<HTMLButtonElement>, corner: number) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const [px, py] = place(event);
    const to: Point = [px + grip.current[0], py + grip.current[1]];
    setQuad((before) => moveCorner(before, corner, to));
  };
  const step = (event: KeyboardEvent, corner: number) => {
    const by = KEYS[event.key];
    if (!by) return;
    event.preventDefault();
    setQuad((before) => {
      const [x, y] = before[corner] ?? [0, 0];
      return moveCorner(before, corner, [x + by[0], y + by[1]]);
    });
  };

  const outline = `M${quad.map(([x, y]) => `${String(x * width)} ${String(y * height)}`).join('L')}Z`;
  return (
    <div className="corners">
      <div ref={view} className="corners-view" style={{ width, height }}>
        <canvas ref={canvas} aria-hidden="true" />
        <svg viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
          <path className="corners-shade" fillRule="evenodd" d={`M0 0H${String(width)}V${String(height)}H0Z${outline}`} />
          <path className="corners-edge" d={outline} />
        </svg>
        {quad.map((point, i) => (
          <button
            key={i}
            type="button"
            className="corners-grip"
            aria-label={t(`books.cover.corner${String(i + 1)}`)}
            style={{ left: `${String(point[0] * 100)}%`, top: `${String(point[1] * 100)}%` }}
            onPointerDown={(event) => take(event, point)}
            onPointerMove={(event) => pull(event, i)}
            onKeyDown={(event) => step(event, i)}
          />
        ))}
      </div>
      <div className="corners-result">
        <p className="sub">{t('books.cover.cornersHint')}</p>
        <canvas ref={preview} className="cover" role="img" aria-label={t('books.cover.preview')} />
      </div>
      <button type="button" className="primary" disabled={busy} onClick={() => onDone(coverOf(photo, quad))}>
        {t(busy ? 'books.cover.saving' : 'books.cover.use')}
      </button>
    </div>
  );
}
