import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import type { StatusBarProps } from '../../core/module.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { BookCover } from './BookCover.tsx';
import { FinishForm } from './BookPages.tsx';
import { onBooksChanged } from './data.ts';
import type { Book } from './types.ts';

/** FR-BOOK-005: the book started last, of those being read. */
export function newestStarted(books: readonly Book[]): Book | null {
  return books.filter((b) => b.status === 'started').reduce<Book | null>((newest, b) => (newest === null || b.startedAt > newest.startedAt ? b : newest), null);
}

/**
 * FR-STATUS-001, FR-STATUS-002: the book the user is reading, as a row attached to the tab bar
 * like a mini player; tapping it opens "finish". FR-STATUS-003: with no book nothing floats; the
 * shell marks Add instead, told through `onState`.
 */
export function StatusBar({ openTab, onState }: StatusBarProps) {
  const { t } = useI18n();
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [finishing, setFinishing] = useState<Book | null>(null);
  const [changes, setChanges] = useState(0);

  useEffect(() => onBooksChanged(() => setChanges((n) => n + 1)), []);
  useEffect(() => {
    let current = true;
    void api<{ books: Book[] }>('GET', 'books/mine')
      .then((result) => current && setBook(result.ok ? newestStarted(result.data.books) : null))
      .catch(() => current && setBook(null));
    return () => {
      current = false;
    };
  }, [changes]);

  useEffect(() => {
    onState?.(book === undefined ? 'loading' : book ? 'reading' : 'idle');
  }, [book, onState]);

  return (
    <>
      {book && (
        <button
          type="button"
          className={`status-bar status-${book.ring}`}
          aria-label={t('books.readingRow', { title: book.title, ring: t(`books.ring.${book.ring}`) })}
          onClick={() => setFinishing(book)}
        >
          {/* The ring shows as the cover's spine in its colour; the label names it. */}
          <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
          <span className="grow">
            <span className="sub">{t('books.readingNow')}</span>
            <b className="one">{book.title}</b>
          </span>
          <span className="status-finish" aria-hidden="true">
            {t('books.finishShort')}
          </span>
        </button>
      )}
      {finishing && (
        <Sheet title={t('books.finish')} onClose={() => setFinishing(null)} closeLabel={t('confirm.cancel')}>
          <FinishForm
            book={finishing}
            onFinished={() => {
              setFinishing(null);
              // As in the mockup: the profile shows, with the ring just filled.
              openTab('me');
            }}
          />
        </Sheet>
      )}
    </>
  );
}
