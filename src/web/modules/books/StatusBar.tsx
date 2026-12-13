import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import type { TabId } from '../../core/module.ts';
import { useSession } from '../../core/session.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { BookCover } from './BookCover.tsx';
import { FinishForm } from './BookPages.tsx';
import { loadProfile, onBooksChanged } from './data.ts';
import type { Book } from './types.ts';

/** FR-BOOK-005: the book started last, of those being read. */
export function newestStarted(books: readonly Book[]): Book | null {
  return books.filter((b) => b.status === 'started').reduce<Book | null>((newest, b) => (newest === null || b.startedAt > newest.startedAt ? b : newest), null);
}

/**
 * FR-STATUS-001: above the tab bar, the book the user is reading. Tapping it opens "finish";
 * with no book it offers to add one.
 */
export function StatusBar({ openTab }: { readonly openTab: (tab: TabId) => void }) {
  const { t } = useI18n();
  const { user } = useSession();
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [finishing, setFinishing] = useState<{ book: Book; ringFilled: boolean } | null>(null);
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

  if (book === undefined) return null;

  const open = async () => {
    if (!book) {
      openTab('add');
      return;
    }
    // Whether finishing fills a ring decides if it swells on the profile (FR-RING-002).
    const profile = await loadProfile(user.id, null);
    setFinishing({ book, ringFilled: profile?.season === profile?.seasons[0] && (profile?.rings.includes(book.ring) ?? false) });
  };

  return (
    <>
      <button type="button" className="status-bar" onClick={() => void open()}>
        {book ? (
          <>
            <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
            <span className="grow">
              <span className="sub">{t('books.readingNow')}</span>
              <b className="one">{book.title}</b>
            </span>
            <span className={`status-ring status-${book.ring}`} aria-label={t(`books.ring.${book.ring}`)} role="img" />
          </>
        ) : (
          <span className="grow link">{t('books.idle')}</span>
        )}
      </button>
      {finishing && (
        <Sheet title={t('books.finish')} onClose={() => setFinishing(null)}>
          <FinishForm
            book={finishing.book}
            ringFilled={finishing.ringFilled}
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
