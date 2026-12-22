import { useId, useLayoutEffect, useRef, useState } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { booksPerRing, chartTop, fall, FLOOR, restOffsets, ringsFor, ringShapes, SHADOW, WIDTH } from './stacks.ts';
import { RINGS } from './types.ts';

type Ring = (typeof RINGS)[number];

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Each ring's colour, lit from above: a lighter top, an edge darker towards its sides, a softly shaded inner wall. */
const mix = (ring: Ring, amount: number, towards: 'white' | 'black') => `color-mix(in srgb, var(--ring-${ring}) ${100 - amount}%, ${towards})`;

/**
 * FR-PROF-006: the group's season as five isometric stacks of rings, one per ring, each finished
 * book a ring. Every time it shows, the rings fall in one after another, each a little differently,
 * and come to rest a little off the middle at random. A tap drops them again. Screen readers hear
 * each stack as text.
 */
export function SeasonStacks({ byRing }: { readonly byRing: Readonly<Record<string, number>> }) {
  const { t } = useI18n();
  const prefix = useId().replace(/:/g, '');
  const counts = RINGS.map((ring) => byRing[ring] ?? 0);
  const per = booksPerRing(counts);
  const rings = counts.map((books) => ringsFor(books, per));
  const top = chartTop(Math.max(...rings));
  // Where each ring rests, new every time the stacks show.
  const [offsets, setOffsets] = useState(() => rings.map((n) => restOffsets(n)));
  const chart = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = chart.current;
    if (!element || still()) return undefined;
    const falling = Array.from(element.querySelectorAll<SVGGElement>('.stack-ring'));
    const animations = falling.map((ring, order) => {
      const { keyframes, duration, delay } = fall(order, falling.length);
      return ring.animate(keyframes, { duration, delay, fill: 'backwards' });
    });
    return () => animations.forEach((animation) => animation.cancel());
    // New resting places are a new fall.
  }, [offsets]);
  const again = () => {
    nudge();
    setOffsets(rings.map((n) => restOffsets(n)));
  };

  return (
    // Only a pleasure for the eye: it tells nothing new, so it is no button to screen readers.
    <div className="card season-stacks" onClick={again}>
      <div ref={chart} className="stacks">
        {RINGS.map((ring, index) => {
          const books = counts[index] ?? 0;
          const shown = rings[index] ?? 0;
          const id = `${prefix}-${ring}`;
          return (
            <div key={ring} className="stack" role="img" aria-label={t(books === 1 ? 'books.group.stackOne' : 'books.group.stack', { ring: t(`books.ring.${ring}`), count: books })}>
              <svg viewBox={`0 ${top} ${WIDTH} ${FLOOR - top}`} aria-hidden="true">
                <defs>
                  <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" style={{ stopColor: mix(ring, 38, 'black') }} />
                    <stop offset="0.4" style={{ stopColor: `var(--ring-${ring})` }} />
                    <stop offset="1" style={{ stopColor: mix(ring, 30, 'black') }} />
                  </linearGradient>
                </defs>
                <ellipse className="stack-shadow" cx={SHADOW.cx} cy={SHADOW.cy} rx={SHADOW.rx} ry={SHADOW.ry} />
                {Array.from({ length: shown }, (_, level) => {
                  const shape = ringShapes(level);
                  return (
                    <g key={level} transform={`translate(${offsets[index]?.[level] ?? 0} 0)`}>
                      <g className="stack-ring">
                        <path d={shape.edge} fill={`url(#${id}-edge)`} />
                        <path d={shape.top} fillRule="evenodd" style={{ fill: mix(ring, 22, 'white') }} />
                        <path d={shape.hole} style={{ fill: mix(ring, 28, 'black') }} />
                      </g>
                    </g>
                  );
                })}
              </svg>
              <b>{books}</b>
              <span className="sub">{t(`books.ring.${ring}`)}</span>
            </div>
          );
        })}
      </div>
      {per > 1 && <p className="sub stacks-share">{t('books.group.share', { count: per })}</p>}
    </div>
  );
}
