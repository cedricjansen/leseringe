import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { goToTab } from '../../core/navigate.ts';
import { BookCover } from './BookCover.tsx';
import { Bookmark } from './Bookmark.tsx';
import { offerNext } from './data.ts';
import { StarLine } from './Rings.tsx';

interface Suggestion {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly rating: number | null;
  readonly readers: number;
}

/**
 * FR-STATUS-003: on the Me screen while nothing is being read: books the user's groups
 * finished, best rated first, each opening Add with the book filled in, and "Find a book".
 */
export function WhatsNext() {
  const { t } = useI18n();
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([]);
  const refresh = useRefresh();

  useEffect(() => {
    let current = true;
    void api<{ suggestions: Suggestion[] }>('GET', 'books/suggestions')
      .then((result) => current && result.ok && setSuggestions(result.data.suggestions))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [refresh]);

  const start = (book: Suggestion) => {
    offerNext({ title: book.title, author: book.author ?? '', coverUrl: book.coverUrl });
    goToTab('add');
  };

  return (
    <section aria-labelledby="whats-next">
      <p className="section-title" id="whats-next">
        {t('books.next.title')}
      </p>
      <div className="list">
        {suggestions.length === 0 && <div className="row sub">{t('books.next.none')}</div>}
        {suggestions.map((book) => (
          <div key={`${book.title}|${book.author ?? ''}`} className="result-row">
            <button type="button" className="row" onClick={() => start(book)}>
              <BookCover title={book.title} coverUrl={book.coverUrl} small />
              <span className="grow">
                <b className="one">{book.title}</b>
                {book.author && <span className="sub one">{book.author}</span>}
                <span className="sub">
                  {book.rating !== null && <StarLine rating={Math.round(book.rating)} />} {book.readers === 1 ? t('books.next.reader') : t('books.next.readers', { count: book.readers })}
                </span>
              </span>
            </button>
            <Bookmark book={book} />
          </div>
        ))}
        <button type="button" className="row link-row" onClick={() => goToTab('add')}>
          <span className="grow link">{t('books.next.find')}</span>
        </button>
      </div>
    </section>
  );
}
