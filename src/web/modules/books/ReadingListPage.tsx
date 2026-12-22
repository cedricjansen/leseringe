import { useLayoutEffect, useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { useMePages } from '../../core/session.ts';
import { showToast } from '../../core/toast.tsx';
import { BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { BookCover } from './BookCover.tsx';
import { EntryHint } from './EntryHint.tsx';
import { EntrySheets, type OpenEntry } from './EntrySheets.tsx';
import { PickSheet } from './PickSheet.tsx';
import { addForLater, fillsRing, startEntry, tickOff, useReadingList, type ListEntry } from './readingList.ts';

const FILTERS = ['all', 'ring', 'friends'] as const;

/** FR-LIST-001 to FR-LIST-007: the whole reading list, opened from "Up next". */
export function ReadingListPage() {
  const { t } = useI18n();
  const pages = useMePages();
  const list = useReadingList();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [open, setOpen] = useState<OpenEntry | null>(null);
  const [picking, setPicking] = useState(false);
  // Opened from further down the profile, it still starts at its top.
  useLayoutEffect(() => {
    document.getElementById('main')?.scrollTo(0, 0);
  }, []);
  const rings = list?.rings ?? [];
  const fits = (entry: ListEntry) => filter === 'all' || (filter === 'ring' ? fillsRing(entry, rings) : entry.from !== null);
  const entries = list?.entries.filter(fits) ?? [];

  return (
    <div className="settings reading-list">
      <NavBar back={{ label: t('tab.me'), onClick: pages.close }} title={t('books.list.title')} />
      <div className="board-filters" role="group" aria-label={t('books.list.filter')}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`books.list.filter.${f}`)}
          </button>
        ))}
      </div>
      {!list && (
        <Skeleton>
          <BoneList count={4} lead="cover-small" />
        </Skeleton>
      )}
      {list && (
        <>
          <div className="list">
            {entries.length === 0 && <div className="row sub">{t(list.failed ? 'books.list.error' : filter === 'all' ? 'books.list.empty' : 'books.list.filterEmpty')}</div>}
            {entries.map((entry) => (
              <div key={entry.id} className="result-row">
                <button type="button" className="tick" aria-label={t('books.list.tick', { title: entry.title })} onClick={() => setOpen({ entry, read: true })}>
                  <i />
                </button>
                <button type="button" className="row" onClick={() => setOpen({ entry, read: false })}>
                  <BookCover title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} small />
                  <span className="grow">
                    <b className="one">{entry.title}</b>
                    <span className="sub one">{entry.author ?? t('books.list.ownEntry')}</span>
                    <EntryHint entry={entry} rings={rings} />
                  </span>
                </button>
              </div>
            ))}
            <button type="button" className="row link-row" onClick={addForLater}>
              <span className="grow link">{t('books.list.addOne')}</span>
            </button>
          </div>
          {list.entries.length > 1 && (
            <button type="button" className="link own" onClick={() => setPicking(true)}>
              {t('books.list.pickOne')}
            </button>
          )}
          {list.read.length > 0 && (
            <>
              <p className="section-title">{t('books.list.readBooks')}</p>
              <div className="list">
                {list.read.map((entry) => (
                  <div key={entry.id} className="row">
                    <BookCover title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} small />
                    <span className="grow">
                      <b className="one">{entry.title}</b>
                      <button type="button" className="link small" onClick={() => void tickOff(entry, false).then((ok) => ok || showToast(t('books.error')))}>
                        {t('books.list.back')}
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {open && <EntrySheets key={`${open.entry.id}-${String(open.read)}`} open={open} rings={rings} onChange={setOpen} />}
      {picking && list && <PickSheet entries={list.entries} rings={rings} onStart={(entry) => startEntry(entry)} onClose={() => setPicking(false)} />}
    </div>
  );
}
