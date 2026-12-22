import { useEffect, useRef } from 'react';
import { onThemeChange } from '../../core/theme.ts';
import { HEIGHT, LINE, LINE_X, outline, penAt, RING, ringCentres, ringsLine, type Stroke, THICK, writtenUntil } from './ringsLine.ts';

/** How long the pen takes (ms). */
const WRITING = 3600;
/** How far either side of a crossing the upper ring is drawn again, and the gap it leaves (radians, points). */
const ARC = 0.2;
const GAP = 3;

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

  // The rings, each in one go, so there are no seams.
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  pen.lineWidth = THICK;
  pen.strokeStyle = grey;
  const swept: number[] = [];
  for (const { kind, points, ring = 0 } of written) {
    if (kind !== 'ring') continue;
    pen.beginPath();
    points.forEach((p, i) => (i === 0 ? pen.moveTo(p.x, p.y) : pen.lineTo(p.x, p.y)));
    pen.stroke();
    swept[ring] = points.length * 3;
  }
  // Interlocked: of two rings, the later one lies above at the upper crossing, the earlier one below.
  const centres = ringCentres(width);
  centres.forEach((a, i) => {
    const b = centres[i + 1];
    if (!b || (swept[i + 1] ?? 0) < 360) return;
    const apart = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const half = Math.sqrt(RING ** 2 - (apart / 2) ** 2);
    const across = [(b[1] - a[1]) / apart, -(b[0] - a[0]) / apart] as const;
    for (const [side, over] of [
      [1, b],
      [-1, a],
    ] as const) {
      const x = (a[0] + b[0]) / 2 + side * half * across[0];
      const y = (a[1] + b[1]) / 2 + side * half * across[1];
      const angle = Math.atan2(y - over[1], x - over[0]);
      pen.lineCap = 'butt';
      for (const [thick, style, arc] of [
        [THICK + 2 * GAP, colour('--bg'), ARC],
        [THICK, grey, ARC + 0.1],
      ] as const) {
        pen.beginPath();
        pen.arc(over[0], over[1], RING, angle - arc, angle + arc);
        pen.lineWidth = thick;
        pen.strokeStyle = style;
        pen.stroke();
      }
    }
  });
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
