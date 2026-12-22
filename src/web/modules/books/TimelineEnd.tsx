import { useEffect, useRef } from 'react';
import { onThemeChange } from '../../core/theme.ts';
import { HEIGHT, LINE, LINE_X, outline, penAt, RING, ringCentres, ringsLine, type Stroke, THICK, writtenUntil } from './ringsLine.ts';

/** How long the pen takes (ms). */
const WRITING = 3600;
function paint(canvas: HTMLCanvasElement, share: number): void {
  const pen = canvas.getContext('2d');
  const width = canvas.clientWidth;
  if (!pen || width === 0) return;
  const dense = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dense);
  canvas.height = Math.round(HEIGHT * dense);
  pen.setTransform(dense, 0, 0, dense, 0, 0);
  const css = getComputedStyle(canvas);
  const colour = (name: string) => css.getPropertyValue(name).trim();
  const grey = colour('--ring-quiet');
  const written = writtenUntil(ringsLine(width), share);

  const fill = (points: Stroke['points'], style: string | CanvasGradient) => {
    pen.beginPath();
    outline(points).forEach(([x, y], k) => (k === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
    pen.closePath();
    pen.fillStyle = style;
    pen.fill();
  };
  // The timeline's line goes on in its own colour and turns into the grey of the rings on the way over.
  const [first] = written;
  if (first) {
    const fade = pen.createLinearGradient(LINE_X + LINE, 0, (ringCentres(width)[0]?.[0] ?? 0) - RING - THICK, 0);
    fade.addColorStop(0, `${grey}00`);
    fade.addColorStop(1, grey);
    fill(first.points, colour('--sep'));
    fill(first.points, fade);
  }

  // The rings, each in one go and all solid, so there are no seams and no gaps where they cross.
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  pen.lineWidth = THICK;
  pen.strokeStyle = grey;
  for (const { kind, points } of written) {
    if (kind !== 'ring') continue;
    pen.beginPath();
    points.forEach((p, i) => (i === 0 ? pen.moveTo(p.x, p.y) : pen.lineTo(p.x, p.y)));
    pen.stroke();
  }
  // Then what joins them, with the round tip of the pen.
  for (const { kind, points } of written.slice(1)) {
    const tip = points.at(-1);
    if (kind !== 'line' || !tip) continue;
    fill(points, grey);
    pen.beginPath();
    pen.arc(tip.x, tip.y, tip.w / 2, 0, 2 * Math.PI);
    pen.fill();
  }
  canvas.dataset['written'] = share >= 1 ? 'all' : 'part';
}

/** FR-BOARD-012: the timeline's line writes the five rings, once, when the end comes into view. */
export function TimelineEnd() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    let share = 0;
    let frame = 0;
    const show = () => paint(element, share);
    show();
    const write = () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        share = 1;
        show();
        return;
      }
      let started: number | null = null;
      frame = requestAnimationFrame(function draw(now) {
        started ??= now;
        const time = (now - started) / WRITING;
        share = penAt(time);
        show();
        if (time < 1) frame = requestAnimationFrame(draw);
      });
    };
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        write();
      },
      { threshold: 0.45 },
    );
    seen.observe(element);
    const resized = new ResizeObserver(show);
    resized.observe(element);
    const stopTheme = onThemeChange(show);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      resized.disconnect();
      stopTheme();
    };
  }, []);
  return <canvas ref={canvas} className="timeline-end" aria-hidden="true" />;
}
