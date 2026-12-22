import { useEffect, useMemo, useRef, useState } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { fall } from '../books/index.ts';
import type { Ring } from '../map/index.ts';
import { pagesRead, type SeasonBook } from './journey.ts';
import { BOOK_HEIGHT, BOOK_WIDTH, CM_PER_PAGE, NOTICES, pickThing, scene, STANDS_UP, type Shape, type Thing } from './things.ts';
import { calm, useSeen } from './useSeen.ts';

const COLOURS: Readonly<Record<string, string>> = { B: 'var(--ring-europe)', Y: 'var(--ring-asia)', G: 'var(--ring-oceania)', R: 'var(--ring-americas)', K: 'var(--art-dark)' };
const colour = (name: unknown): string => COLOURS[String(name)] ?? String(name);

function Drawing({ shapes }: { readonly shapes: readonly Shape[] }) {
  return shapes.map((shape, i) => {
    const [kind, a, b, c, d, e, f] = shape as readonly [string, ...(string | number)[]];
    if (kind === 'g') {
      return (
        <g key={i} transform={String(a)}>
          <Drawing shapes={shape[2] as readonly Shape[]} />
        </g>
      );
    }
    if (kind === 'r') return <rect key={i} x={a} y={b} width={c} height={d} fill={colour(e)} rx={f} />;
    if (kind === 'c') return <circle key={i} cx={a} cy={b} r={c} fill={colour(d)} />;
    if (kind === 'e') return <ellipse key={i} cx={a} cy={b} rx={c} ry={d} fill={colour(e)} />;
    if (kind === 'l') return <path key={i} d={String(a)} fill="none" stroke={colour(b)} strokeWidth={c} strokeLinecap="round" strokeLinejoin="round" />;
    return <path key={i} d={String(a)} fill={colour(b)} />;
  });
}

const KEY = 'or.tower';
function recentThings(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return [];
  }
}
function remember(thing: Thing): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...recentThings().filter((key) => key !== thing.key), thing.key].slice(-4)));
  } catch {
    // Private mode: things may come back sooner.
  }
}

/** More falling pieces than this would be too many to follow: neighbours then fall as one. */
const MOST_PIECES = 36;

interface Piece {
  readonly ring: Ring;
  readonly pages: number;
}

/** FR-STATS-007: the group's pages as one pile of books, beside or under something about as tall. */
export function BookTower({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const { t } = useI18n();
  const { pages, known } = pagesRead(finished);
  return (
    <section className="card widget half tall" aria-label={t('stats.tower')}>
      {pages === 0 ? (
        <>
          <h2 className="widget-title">{t('stats.tower')}</h2>
          <p className="sub">{t('stats.tower.empty')}</p>
        </>
      ) : (
        <Pile key={pages} finished={finished} lying={pages * CM_PER_PAGE} standing={known * BOOK_HEIGHT} />
      )}
    </section>
  );
}

interface Shown {
  readonly thing: Thing | null;
  /** FR-STATS-013: the books stand on top of each other instead of lying. */
  readonly upright: boolean;
  readonly notice: number;
  readonly round: number;
}

function Pile({ finished, lying, standing }: { readonly finished: readonly SeasonBook[]; readonly lying: number; readonly standing: number }) {
  const { t, locale } = useI18n();
  const [box, seen] = useSeen<HTMLButtonElement>(0.5, 1500);
  const pile = useRef<HTMLSpanElement>(null);
  const choose = (notice: number, round: number): Shown => {
    const upright = Math.random() < STANDS_UP;
    return { thing: pickThing(upright ? standing : lying, recentThings()), upright, notice: upright ? (notice + 1) % NOTICES : notice, round };
  };
  const [shown, setShown] = useState(() => choose(Math.floor(Math.random() * NOTICES), 0));
  const { thing, upright, notice, round } = shown;
  const cm = upright ? standing : lying;

  // The lowest book is the first one finished.
  const pieces = useMemo(() => {
    const books = finished.filter((entry) => entry.book.pages !== null).toSorted((a, b) => (a.book.finishedAt ?? '').localeCompare(b.book.finishedAt ?? ''));
    const share = Math.max(1, Math.ceil(books.length / MOST_PIECES));
    return Array.from({ length: Math.ceil(books.length / share) }, (_, i): Piece[] => books.slice(i * share, (i + 1) * share).map(({ book }) => ({ ring: book.ring, pages: book.pages ?? 0 })));
  }, [finished]);

  useEffect(() => {
    if (thing) remember(thing);
  }, [thing]);

  // FR-PROF-006: they fall as the rings do, the thing on top last.
  useEffect(() => {
    if (!seen || calm()) return undefined;
    const falling = Array.from(pile.current?.querySelectorAll<HTMLElement>('[data-falls]') ?? []);
    const running = falling.map((element) => {
      const order = Number(element.dataset['falls']);
      const { keyframes, delay, duration } = fall(order, falling.length, Math.random, upright ? 2.2 : 1);
      return element.animate(keyframes, { delay, duration, fill: 'backwards' });
    });
    return () => running.forEach((animation) => animation.cancel());
  }, [seen, round, upright]);

  if (!thing) return null;
  const { scale, onTop } = scene(cm, thing);
  const length = (value: number) => {
    const format = (n: number, digits: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
    return value < 100 ? `${format(value, value < 10 ? 1 : 0)}\u00a0cm` : `${format(value / 100, 1)}\u00a0m`;
  };
  const ratio = cm / thing.cm;
  const comparison = t(ratio > 1.07 ? 'stats.tower.taller' : ratio < 0.93 ? 'stats.tower.shorter' : 'stats.tower.same', { thing: t(`stats.thing.${thing.key}`), height: length(thing.cm) });
  const drawing = (
    <svg
      key={round}
      className={onTop ? 'tower-thing' : 'tower-thing beside'}
      viewBox={`0 0 ${String(thing.width)} 100`}
      width={(thing.cm * scale * thing.width) / 100}
      height={thing.cm * scale}
      data-thing={thing.key}
    >
      <Drawing shapes={thing.shapes} />
    </svg>
  );
  const again = () => {
    nudge();
    setShown(choose(notice, round + 1));
  };
  return (
    <button ref={box} type="button" className={`widget-tile${seen ? ' play' : ''}`} onClick={again}>
      <span className="widget-title">{t('stats.tower')}</span>
      <span ref={pile} className={`tower${seen || calm() ? '' : ' waiting'}`} aria-hidden="true">
        <span className="tower-pile">
          {onTop && (
            <span data-falls={pieces.length} className="tower-top">
              {drawing}
            </span>
          )}
          {pieces
            .map((books, i) => (
              <span key={i} data-falls={i} className="tower-piece">
                {books.toReversed().map(({ ring, pages }, j) => (
                  <span
                    key={j}
                    className="tower-book"
                    // Width and thickness share one scale: a real book's proportions at every height.
                    style={{ width: BOOK_WIDTH * scale * (0.94 + ((pages * 7 + i * 13 + j * 5) % 13) / 100), height: (upright ? BOOK_HEIGHT : pages * CM_PER_PAGE) * scale, marginLeft: (((i * 17 + j * 5) % 7) - 3) * (upright ? 0.35 : 0.12) * scale, background: `var(--ring-${ring})` }}
                  />
                ))}
              </span>
            ))
            .toReversed()}
        </span>
        {!onTop && drawing}
      </span>
      <span>
        <b className="tower-height">{t('stats.tower.about', { height: length(cm) })}</b>
        <span className={`sub tower-comparison${upright ? ' short' : ''}`}>{comparison}</span>
        {upright && <span className="tower-notice">{t(`stats.tower.notice.${String(notice)}`, { height: length(lying) })}</span>}
      </span>
    </button>
  );
}
