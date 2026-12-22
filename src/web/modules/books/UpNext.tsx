import { useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { useMePages } from '../../core/session.ts';
import { Bone, Skeleton } from '../../core/Skeleton.tsx';
import { BookCover } from './BookCover.tsx';
import { EntryHint } from './EntryHint.tsx';
import { EntrySheets, type OpenEntry } from './EntrySheets.tsx';
import { ReadingListPage } from './ReadingListPage.tsx';
import { addForLater, startEntry, useReadingList } from './readingList.ts';

/** FR-LIST-001: "Up next" on one's own profile: one book of the reading list, the next ones behind it. */
export function UpNext() {
  const { t } = useI18n();
  const pages = useMePages();
  const list = useReadingList();
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<OpenEntry | null>(null);
  const entries = list?.entries ?? [];
  const entry = entries[at % Math.max(1, entries.length)];
  // The covers behind, only as many as there are books.
  const behind = [2, 1].flatMap((k) => (entries.length > k ? [entries[(at + k) % entries.length]] : []));
  return (
    <section aria-labelledby="up-next">
      <div className="title-row">
        <p className="section-title" id="up-next">
          {t('books.list.upNext')}
        </p>
        {list && (list.entries.length > 0 || list.read.length > 0) && (
          <button type="button" className="link" onClick={() => pages.open(<ReadingListPage />)}>
            {t('books.list.open', { count: list.entries.length })}
          </button>
        )}
        {list && (
          <button type="button" className="link" aria-label={t('books.list.addOne')} onClick={addForLater}>
            {t('books.list.add')}
          </button>
        )}
      </div>
      {!list && (
        <Skeleton className="card up-next">
          <Bone shape="cover" />
          <div className="grow bone-lines">
            <Bone shape="title" />
            <Bone shape="short" />
          </div>
        </Skeleton>
      )}
      {list && !entry && <div className="card sub">{t(list.failed ? 'books.list.error' : 'books.list.empty')}</div>}
      {list && entry && (
        <div className="card up-next">
          <button type="button" className="deck" aria-label={entry.title} onClick={() => setOpen({ entry, read: false })}>
            {behind.map((book, i) => book && <BookCover key={`behind-${String(i)}-${book.id}`} title={book.title} ring={book.ring} coverUrl={book.coverUrl} />)}
            <span className="deck-top" key={`${entry.id}-${String(at)}`}>
              <BookCover title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} />
            </span>
          </button>
          <div className="grow">
            <b className="two">{entry.title}</b>
            <span className="sub one">{entry.author ?? t('books.list.ownEntry')}</span>
            <EntryHint entry={entry} rings={list.rings} />
            <div className="up-next-actions">
              <button type="button" className="primary small" onClick={() => startEntry(entry)}>
                {t('books.list.start')}
              </button>
              {entries.length > 1 && (
                <button type="button" className="chip" onClick={() => setAt((n) => (n + 1) % entries.length)}>
                  {t('books.list.next')} ›
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {list && open && <EntrySheets key={`${open.entry.id}-${String(open.read)}`} open={open} rings={list.rings} onChange={setOpen} />}
    </section>
  );
}
