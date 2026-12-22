import { PersonPhoto } from '../../core/PersonPage.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useState } from 'react';
import { HeartPop, Reactions, type Reaction } from './Reactions.tsx';
import { useDoubleTap } from './doubleTap.ts';
import type { Book } from './types.ts';

/** The rings on the medal: one, three in a row, or the five as on the logo. */
const MEDALS: Readonly<Record<number, { readonly box: string; readonly rings: readonly (readonly [number, number])[] }>> = {
  1: { box: '0 0 100 100', rings: [[50, 50]] },
  3: { box: '0 0 250 100', rings: [[45, 50], [125, 50], [205, 50]] },
  5: { box: '0 0 250 118', rings: [[45, 45], [125, 45], [205, 45], [85, 75], [165, 75]] },
};

/**
 * FR-BOARD-008: a milestone as an achievement across the whole width of Activity, in the ring's
 * colour (all five colours for all five rings): a medal that pops in, a shine that sweeps over
 * it once, and reactions.
 */
export function MilestoneCard({
  kind,
  place,
  user,
  book,
  at,
  reactions,
}: {
  readonly kind: 'ring' | 'rings';
  /** The first ring (1) or the third (3); all five are `kind` "rings". */
  readonly place: number;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: Book;
  readonly at: string;
  readonly reactions: readonly Reaction[];
}) {
  const { t, locale } = useI18n();
  // FR-BOARD-011: a double tap on the card adds a ❤️.
  const [hearts, setHearts] = useState(0);
  const tap = useDoubleTap(() => setHearts((n) => n + 1));
  const ring = t(`books.ring.${book.ring}`);
  const season = String(book.season ?? new Date(at).getFullYear());
  const count = kind === 'rings' ? 5 : place === 3 ? 3 : 1;
  const medal = MEDALS[count] ?? MEDALS[1] ?? { box: '0 0 100 100', rings: [] };
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(at));
  const title =
    kind === 'rings'
      ? t('books.milestone.rings', { name: user.displayName })
      : t(place === 3 ? 'books.milestone.third' : 'books.milestone.first', { name: user.displayName, ring });
  return (
    <article className={`milestone double-tap ${kind === 'rings' ? 'all-rings' : `ev-${book.ring}`}`} aria-label={title} onClick={tap}>
      <span className="shine" aria-hidden="true" />
      <HeartPop pops={hearts} />
      <div className="milestone-top">
        <span className={`medal medal-${String(count)}`} aria-hidden="true">
          <svg viewBox={medal.box}>
            {medal.rings.map(([x, y]) => (
              <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="34" />
            ))}
          </svg>
        </span>
        <div className="grow">
          <p className="milestone-label">
            {t('books.milestone.badge')} · {day}
          </p>
          <h3>{title}</h3>
          {/* About the rings only, not the book (owner's decision). */}
          <p className="milestone-sub">
            <PersonPhoto user={user} />
            <span>{kind === 'rings' ? t('books.milestone.ringsSub', { season }) : t('books.milestone.ringSub', { ring, season })}</span>
          </p>
        </div>
      </div>
      {/* Reactions, but no comments (owner's decision). */}
      <div className="entry-actions">
        <Reactions path={`books/${book.id}/reactions/${kind}`} reactions={reactions} doubleTap />
      </div>
    </article>
  );
}
