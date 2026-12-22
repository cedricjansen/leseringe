import { useState } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { showToast } from '../../core/toast.tsx';
import { addToList, again, removeById, useReadingList, type NewEntry } from './readingList.ts';
import { onList } from './searchQuery.ts';

/** Where a tapped bookmark looks for the cover that flies to the Me tab. */
const PLACE = '.ev, .cover-cell, .result-row, .now-reading li, .map-card-books li, .book-page, .scanned';
const FLIGHT_MS = 560;
const STEPS = 12;

/** The cover flies in an arc to the Me tab, where the list is; not with reduced motion. */
function fly(button: HTMLElement): void {
  const cover = button.closest(PLACE)?.querySelector<HTMLElement>('.cover');
  const goal = document.querySelector('.tabbar button:last-of-type .icon');
  if (!cover || !goal || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = cover.getBoundingClientRect();
  const to = goal.getBoundingClientRect();
  const copy = cover.cloneNode(true) as HTMLElement;
  copy.classList.add('cover-flight');
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, { left: `${String(from.left)}px`, top: `${String(from.top)}px`, width: `${String(from.width)}px`, height: `${String(from.height)}px` });
  document.body.appendChild(copy);
  const dx = to.left + to.width / 2 - from.left - from.width / 2;
  const dy = to.top + to.height / 2 - from.top - from.height / 2;
  const frames = Array.from({ length: STEPS }, (_, i) => {
    const k = i / (STEPS - 1);
    const y = dy * k * k - 70 * Math.sin(Math.PI * k);
    return { transform: `translate(${String(dx * k)}px, ${String(y)}px) scale(${String(1 - 0.8 * k)}) rotate(${String(14 * k)}deg)`, opacity: k > 0.9 ? 0.3 : 1 };
  });
  const flight = copy.animate(frames, { duration: FLIGHT_MS });
  flight.onfinish = () => copy.remove();
  flight.oncancel = () => copy.remove();
}

/** FR-LIST-002: puts a book on the reading list with one tap, and takes it off with the next; both can be undone. */
export function Bookmark({ book, from, words = false, big = false }: { readonly book: NewEntry; readonly from?: string | undefined; readonly words?: boolean; readonly big?: boolean }) {
  const { t } = useI18n();
  const list = useReadingList();
  // While the server is asked, the button already shows what was tapped.
  const [turning, setTurning] = useState<boolean | null>(null);
  const entry = list?.entries.find((e) => onList({ title: book.title, author: book.author, isbn: book.isbn ?? null }, [e]));
  const on = turning ?? entry !== undefined;
  const undo = (run: () => Promise<boolean>) => ({ label: t('books.list.undo'), run: () => void run().then((ok) => ok || showToast(t('books.error'))) });

  const toggle = async (button: HTMLElement) => {
    if (!list || turning !== null) return;
    nudge();
    setTurning(!entry);
    if (entry) {
      const gone = await removeById(entry.id);
      setTurning(null);
      if (!gone) showToast(t('books.error'));
      else showToast(t('books.list.removed'), undo(async () => typeof (await addToList(again(entry))) !== 'string'));
      return;
    }
    fly(button);
    const added = await addToList({ ...book, from: from ?? null });
    setTurning(null);
    if (typeof added === 'string') showToast(t(added === 'full' ? 'books.list.full' : 'books.error'));
    else showToast(t('books.list.added'), undo(() => removeById(added.id)));
  };

  return (
    <button
      type="button"
      className={`bookmark${on ? ' on' : ''}${words ? ' words' : ''}${big ? ' primary second' : ''}`}
      aria-pressed={on}
      aria-label={words || big ? undefined : t('books.list.mark', { title: book.title })}
      disabled={!list}
      onClick={(event) => void toggle(event.currentTarget)}
    >
      {!big && (
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 3.5h12v17l-6-4.6-6 4.6z" />
        </svg>
      )}
      {words && t(on ? 'books.list.marked' : 'books.list.want')}
      {big && t(on ? 'books.list.marked' : 'books.list.keep')}
    </button>
  );
}
