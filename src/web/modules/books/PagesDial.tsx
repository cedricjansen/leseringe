import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { coast, drag, MAX_PAGES, MIN_PAGES, PAGE_WIDTH, release, REST_PAGES, restingAt, typedPages, type Dial } from './dial.ts';

/** At most one light tick in this time; the tens always tick. */
const TICK_EVERY_MS = 45;
const KEYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -50, PageUp: 50 };
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The scale around the page under the mark. */
function draw(canvas: HTMLCanvasElement, at: number): void {
  const context = canvas.getContext('2d');
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!context || width === 0) return;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const style = getComputedStyle(canvas);
  const colour = (name: string) => style.getPropertyValue(name).trim();
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.textAlign = 'center';
  context.font = `600 13px ${style.fontFamily}`;
  const reach = width / 2 / PAGE_WIDTH + 3;
  for (let page = Math.max(MIN_PAGES, Math.ceil(at - reach)); page <= Math.min(MAX_PAGES, at + reach); page++) {
    const x = width / 2 + (page - at) * PAGE_WIDTH;
    const ten = page % 10 === 0;
    const five = page % 5 === 0;
    context.fillStyle = colour(ten ? '--text' : '--sub');
    context.globalAlpha = ten ? 1 : five ? 0.8 : 0.45;
    context.fillRect(x - (ten ? 1 : 0.5), 34, ten ? 2 : 1, ten ? 26 : five ? 18 : 12);
    if (ten) context.fillText(String(page), x, 24);
  }
  context.globalAlpha = 1;
  context.fillStyle = colour('--tint');
  context.fillRect(width / 2 - 1.5, 30, 3, 44);
}

/**
 * FR-BOOK-017: a book's page count: a dial dragged sideways, slowly for single pages and with a
 * flick for hundreds, buttons for one more or less, and a field for digits. Empty until touched.
 */
export function PagesDial({ value, onChange }: { readonly value: number | null; readonly onChange: (pages: number | null) => void }) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const dial = useRef<Dial>(restingAt(value ?? REST_PAGES));
  const shown = useRef<number | null>(value);
  const finger = useRef<{ x: number; at: number } | null>(null);
  const frame = useRef(0);
  const ticked = useRef(0);

  const paint = useCallback(() => {
    if (canvas.current) draw(canvas.current, dial.current.at);
  }, []);
  const stop = () => cancelAnimationFrame(frame.current);

  // The dial moved: the number follows, with a light tick per page.
  const move = (next: Dial) => {
    dial.current = next;
    const page = Math.round(next.at);
    if (page !== shown.current) {
      const tens = Math.floor(page / 10) !== Math.floor((shown.current ?? REST_PAGES) / 10);
      const now = performance.now();
      if (tens || now - ticked.current > TICK_EVERY_MS) {
        nudge(tens ? 12 : 5);
        ticked.current = now;
      }
      shown.current = page;
      onChange(page);
    }
    paint();
  };

  // Typed, or set from outside: the dial follows the number.
  useEffect(() => {
    if (value !== shown.current) {
      shown.current = value;
      if (value !== null) dial.current = restingAt(value);
    }
    paint();
  }, [value, paint]);
  useEffect(() => {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    window.addEventListener('resize', paint);
    scheme.addEventListener('change', paint);
    return () => {
      window.removeEventListener('resize', paint);
      scheme.removeEventListener('change', paint);
      cancelAnimationFrame(frame.current);
    };
  }, [paint]);

  const step = (by: number) => {
    stop();
    move(restingAt((value ?? Math.round(dial.current.at)) + by));
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    stop();
    event.currentTarget.setPointerCapture(event.pointerId);
    finger.current = { x: event.clientX, at: event.timeStamp };
    dial.current = restingAt(dial.current.at);
  };
  const dragged = (event: PointerEvent<HTMLDivElement>) => {
    const last = finger.current;
    if (!last) return;
    finger.current = { x: event.clientX, at: event.timeStamp };
    move(drag(dial.current, event.clientX - last.x, event.timeStamp - last.at));
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const last = finger.current;
    if (!last) return;
    finger.current = null;
    dial.current = release(dial.current, event.timeStamp - last.at);
    if (calm()) {
      move(restingAt(Math.round(dial.current.at)));
      return;
    }
    let before = performance.now();
    const next = (now: number) => {
      const { dial: moved, resting } = coast(dial.current, Math.min(40, Math.max(1, now - before)));
      before = now;
      move(moved);
      if (!resting) frame.current = requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
  };
  const keys = (event: KeyboardEvent) => {
    const by = KEYS[event.key];
    if (by === undefined) return;
    event.preventDefault();
    step(by);
  };

  return (
    <div className="pages-dial">
      <div className="pages-row">
        <button type="button" className="pages-step" aria-label={t('books.pages.less')} onClick={() => step(-1)}>
          −
        </button>
        <input
          className="field"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={5}
          aria-label={t('books.pages')}
          placeholder="–"
          autoComplete="off"
          enterKeyHint="done"
          value={value ?? ''}
          onChange={(event) => {
            stop();
            onChange(typedPages(event.target.value));
          }}
        />
        <button type="button" className="pages-step" aria-label={t('books.pages.more')} onClick={() => step(1)}>
          +
        </button>
      </div>
      <div
        className="dial"
        role="slider"
        tabIndex={0}
        aria-label={t('books.pages.dial')}
        aria-valuemin={MIN_PAGES}
        aria-valuemax={MAX_PAGES}
        aria-valuenow={value ?? REST_PAGES}
        aria-valuetext={value === null ? t('books.pages.none') : String(value)}
        onPointerDown={down}
        onPointerMove={dragged}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={keys}
      >
        <canvas ref={canvas} aria-hidden="true" />
      </div>
    </div>
  );
}
