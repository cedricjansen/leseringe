import { useEffect, useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { RINGS } from './types.ts';

/** Where each ring sits in the interlocked figure: top row Europe, Africa, Americas; below Asia, Oceania. */
const PLACES: Readonly<Record<string, readonly [number, number]>> = {
  europe: [45, 45],
  africa: [125, 45],
  americas: [205, 45],
  asia: [85, 75],
  oceania: [165, 75],
};

/**
 * FR-RING-002, NFR-UI-003: the five interlocked rings of a profile, grey until a book for
 * the ring is finished. A ring just filled (`pop`) colours in with a short swell.
 */
export function Rings({ filled, pop = null }: { readonly filled: readonly string[]; readonly pop?: string | null }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(pop === null);
  const [swelling, setSwelling] = useState(false);
  useEffect(() => {
    if (pop === null) return undefined;
    const fill = setTimeout(() => {
      setShown(true);
      setSwelling(true);
    }, 350);
    const settle = setTimeout(() => setSwelling(false), 950);
    return () => {
      clearTimeout(fill);
      clearTimeout(settle);
    };
  }, [pop]);
  const count = RINGS.filter((r) => filled.includes(r)).length;
  return (
    <svg className="rings" viewBox="0 0 250 118" role="img" aria-label={t('books.ringsLabel', { count })}>
      {RINGS.map((ring) => {
        const [x, y] = PLACES[ring] ?? [0, 0];
        const on = filled.includes(ring) && (ring !== pop || shown);
        return <circle key={ring} cx={x} cy={y} r="34" className={`${on ? `filled ring-${ring}` : 'empty'}${ring === pop && swelling ? ' pop' : ''}`} />;
      })}
    </svg>
  );
}

/** NFR-UI-003: the rings as small dots, in a list. */
export function RingDots({ filled }: { readonly filled: readonly string[] }) {
  const { t } = useI18n();
  const count = RINGS.filter((r) => filled.includes(r)).length;
  return (
    <span className="dots" role="img" aria-label={t('books.ringsLabel', { count })}>
      {RINGS.map((ring) => (
        <span key={ring} className={`dot${filled.includes(ring) ? ` dot-${ring}` : ''}`} />
      ))}
    </span>
  );
}

/** FR-RING-001: one ring to choose, as in the mockup's picker. */
export function RingPicker({ rings, value, onChange }: { readonly rings: readonly string[]; readonly value: string | null; readonly onChange: (ring: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="pick" role="radiogroup" aria-label={t('books.ringQuestion')}>
      {rings.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} className={`pick-${r}${value === r ? ' on' : ''}`} onClick={() => onChange(r)}>
          <i aria-hidden="true" />
          {t(`books.ring.${r}`)}
        </button>
      ))}
    </div>
  );
}

/** FR-BOOK-006: 1 to 5 stars. Tapping the chosen star again clears the rating. */
export function StarInput({ value, onChange }: { readonly value: number | null; readonly onChange: (rating: number | null) => void }) {
  const { t } = useI18n();
  return (
    <div className="stars" role="group" aria-label={t('books.rating')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-pressed={value === n} aria-label={t(n === 1 ? 'books.star' : 'books.stars', { count: n })} onClick={() => onChange(value === n ? null : n)}>
          {value !== null && n <= value ? '★' : '☆'}
        </button>
      ))}
    </div>
  );
}

/** A rating as stars in a line of text. */
export function StarLine({ rating }: { readonly rating: number }) {
  const { t } = useI18n();
  return (
    <span className="star-line" role="img" aria-label={t(rating === 1 ? 'books.star' : 'books.stars', { count: rating })}>
      {'★'.repeat(rating)}
    </span>
  );
}
