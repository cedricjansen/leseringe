import { useEffect, useRef, useState } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { BookCover } from './BookCover.tsx';
import { EntryHint } from './EntryHint.tsx';
import type { ListEntry } from './readingList.ts';

/** The covers that pass by, and where the chosen one stops. */
const PASSING = 22;
const STOP = 18;
/** A cover's width with the gap after it (styles.css, .reel). */
const STEP = 122;
const SPIN_MS = 2300;

/** FR-LIST-007: a book from the list by chance: the covers run past and stop at one. */
export function PickSheet({
  entries,
  rings,
  onStart,
  onClose,
}: {
  readonly entries: readonly ListEntry[];
  readonly rings: readonly string[];
  readonly onStart: (entry: ListEntry) => void;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const [turn, setTurn] = useState(() => ({ round: 0, chance: Math.random() }));
  const [stopped, setStopped] = useState(-1);
  const reel = useRef<HTMLDivElement>(null);
  const picked = entries[Math.floor(turn.chance * entries.length)];

  useEffect(() => {
    const row = reel.current;
    if (!row) return undefined;
    const at = (index: number) => `translateX(${String(-index * STEP)}px)`;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const run = row.animate([{ transform: at(0) }, { transform: at(STOP) }], { duration: calm ? 0 : SPIN_MS, easing: 'cubic-bezier(.1,.7,.1,1)', fill: 'forwards' });
    run.onfinish = () => {
      setStopped(turn.round);
      nudge();
    };
    return () => run.cancel();
  }, [turn.round]);

  if (!picked) return null;
  const done = stopped === turn.round;
  return (
    <Sheet title={t('books.list.picked')} onClose={onClose}>
      <div className="reel" aria-hidden="true">
        <div ref={reel}>
          {Array.from({ length: PASSING }, (_, i) => (i === STOP ? picked : (entries[i % entries.length] ?? picked))).map((entry, i) => (
            <BookCover key={i} title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} />
          ))}
        </div>
      </div>
      <div className={`picked${done ? '' : ' waiting'}`} aria-live="polite">
        {done && (
          <>
            <b>{picked.title}</b>
            <span className="sub">{picked.author ?? t('books.list.ownEntry')}</span>
            <EntryHint entry={picked} rings={rings} />
          </>
        )}
      </div>
      <button type="button" className="primary" disabled={!done} onClick={() => onStart(picked)}>
        {t('books.start')}
      </button>
      <button type="button" className="link own" disabled={!done} onClick={() => setTurn({ round: turn.round + 1, chance: Math.random() })}>
        {t('books.list.again')}
      </button>
    </Sheet>
  );
}
