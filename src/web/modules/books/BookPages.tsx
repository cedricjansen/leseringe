import { InfoGlyph } from '../../core/icons.tsx';
import { openBook } from '../../core/navigate.ts';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api.ts';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { nudge } from '../../core/haptics.ts';
import { useMePages } from '../../core/session.ts';
import { BookCover } from './BookCover.tsx';
import { CoverPhoto } from './CoverPhoto.tsx';
import { countryOptions } from './countries.ts';
import { CountryPicker, type CountryChoice } from './CountryPicker.tsx';
import { PagesDial } from './PagesDial.tsx';
import { booksChanged, loadRegions, rememberFinished } from './data.ts';
import { RingPicker, StarInput } from './Rings.tsx';
import { NavBar } from '../../core/NavBar.tsx';
import { RowIcon } from '../../core/icons.tsx';
import type { Book, Regions } from './types.ts';

const TITLE_MAX = 200;
const AUTHOR_MAX = 100;
const REVIEW_MAX = 500;

/** NFR-UI-008: the bar of a page opened from the Me screen; FR-PAGE-001: with the book's page. */
function BackToMe({ title, actions, book }: { readonly title: string; readonly actions?: ReactNode; readonly book: Book }) {
  const { t } = useI18n();
  const pages = useMePages();
  return (
    <NavBar
      back={{ label: t('tab.me'), onClick: pages.close }}
      title={title}
      actions={
        <>
          <button type="button" className="nav-action glass round" aria-label={t('books.page.open', { title: book.title })} onClick={() => openBook({ bookId: book.id })}>
            <InfoGlyph size={20} />
          </button>
          {actions}
        </>
      }
    />
  );
}

/**
 * FR-BOOK-004, FR-BOOK-006: finishing a book, as in the mockup's sheet: stars and a short
 * review, both optional.
 */
export function FinishForm({
  book,
  onFinished,
  children,
}: {
  readonly book: Book;
  readonly onFinished: () => void;
  readonly children?: ReactNode;
}) {
  const { t } = useI18n();
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function finish(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const text = review.trim();
    const result = await api('POST', `books/${book.id}/finish`, { ...(rating !== null ? { rating } : {}), ...(text ? { review: text } : {}) }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError('books.error');
      return;
    }
    // FR-PROF-005: celebrated on the profile, where the ring colours in (FR-RING-002).
    nudge();
    rememberFinished(book.id);
    booksChanged();
    onFinished();
  }

  return (
    <form onSubmit={(e) => void finish(e)} noValidate>
      <div className="chosen">
        <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} />
        <span className="grow">
          <b>{book.title}</b>
          {book.author && <span className="sub">{book.author}</span>}
        </span>
      </div>
      <StarInput value={rating} onChange={setRating} />
      <textarea
        className="field"
        rows={3}
        maxLength={REVIEW_MAX}
        aria-label={t('books.review')}
        placeholder={t('books.review')}
        value={review}
        onChange={(e) => setReview(e.target.value)}
      />
      <button type="submit" className="primary" disabled={busy}>
        {t('books.finish')}
      </button>
      {children}
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
    </form>
  );
}

/** The finish form as a page of the Me screen, with the way to edit the book. */
export function FinishPage({ book }: { readonly book: Book }) {
  const { t } = useI18n();
  const pages = useMePages();
  return (
    <div className="settings">
      <BackToMe title={t('books.finish')} book={book} />
      <FinishForm book={book} onFinished={pages.close}>
        <button type="button" className="link own" onClick={() => pages.open(<EditPage book={book} />)}>
          {t('books.edit')}
        </button>
      </FinishForm>
    </div>
  );
}

/** FR-BOOK-008: edit, un-finish or delete one's own book. */
export function EditPage({ book }: { readonly book: Book }) {
  const { t, locale } = useI18n();
  const pages = useMePages();
  const { ask, dialog } = useConfirm();
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? '');
  const [coverUrl, setCoverUrl] = useState(book.coverUrl);
  const [ring, setRing] = useState(book.ring);
  const [country, setCountry] = useState<CountryChoice | null>(book.country ? { ring: book.ring, code: book.country } : null);
  const [pageCount, setPageCount] = useState(book.pages);
  const [rating, setRating] = useState(book.rating);
  const [review, setReview] = useState(book.review ?? '');
  const [regions, setRegions] = useState<Regions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finished = book.status === 'finished';

  useEffect(() => {
    let current = true;
    void loadRegions().then((loaded) => current && setRegions(loaded));
    return () => {
      current = false;
    };
  }, []);
  const countries = useMemo(() => (regions ? countryOptions(regions.rings, regions.countries, locale) : []), [regions, locale]);

  // FR-BOOK-016, FR-BOOK-017: only what an older book never had may stay empty.
  const complete = title.trim() !== '' && (country !== null || book.country === null) && (pageCount !== null || book.pages === null);

  const run = async (call: () => Promise<{ ok: boolean } | null>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await call().catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError('books.error');
      return;
    }
    booksChanged();
    pages.close();
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!complete) return;
    const text = review.trim();
    void run(() =>
      api('PUT', `books/${book.id}`, {
        title: title.trim(),
        author: author.trim() || null,
        coverUrl,
        ring,
        country: country?.code ?? null,
        ...(pageCount === null ? {} : { pages: pageCount }),
        rating: finished ? rating : null,
        review: finished && text ? text : null,
      }),
    );
  };
  const unfinish = async () => {
    if (await ask({ message: t('books.confirmUnfinish', { title: book.title }), confirm: t('books.unfinish') })) void run(() => api('POST', `books/${book.id}/unfinish`, {}));
  };
  const remove = async () => {
    if (await ask({ message: t('books.confirmDelete', { title: book.title }), confirm: t('books.delete'), danger: true })) void run(() => api('DELETE', `books/${book.id}`));
  };

  return (
    <form id="edit-book" className="settings add-details" onSubmit={save} noValidate>
      {dialog}
      <BackToMe
        title={t('books.edit')}
        book={book}
        actions={
          <button type="submit" form="edit-book" className="nav-action glass" disabled={busy || !complete}>
            {t('books.save')}
          </button>
        }
      />
      <div className="chosen own-book">
        <CoverPhoto title={title} ring={ring} coverUrl={coverUrl} onChange={setCoverUrl} />
        <div className="grow">
          <input className="field" aria-label={t('books.title')} placeholder={t('books.title')} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          <input className="field" aria-label={t('books.author')} placeholder={t('books.author')} value={author} maxLength={AUTHOR_MAX} onChange={(e) => setAuthor(e.target.value)} />
        </div>
      </div>
      <p className="section-title">{t('books.ringQuestion')}</p>
      <RingPicker
        rings={regions?.rings ?? []}
        value={ring}
        onChange={(next) => {
          setRing(next);
          setCountry((current) => (current && regions?.countries[next]?.includes(current.code) ? { ring: next, code: current.code } : null));
        }}
      />
      <p className="section-title">{t('books.where')}</p>
      <CountryPicker
        options={countries}
        rings={regions?.rings ?? []}
        ring={ring}
        value={country}
        optional={book.country === null}
        onChange={(choice) => {
          setCountry(choice);
          if (choice) setRing(choice.ring);
        }}
      />
      <p className="section-title">{t('books.pages')}</p>
      <PagesDial value={pageCount} onChange={setPageCount} />
      {finished && (
        <>
          <p className="section-title">{t('books.rating')}</p>
          <StarInput value={rating} onChange={setRating} />
          <textarea className="field" rows={3} maxLength={REVIEW_MAX} aria-label={t('books.review')} placeholder={t('books.review')} value={review} onChange={(e) => setReview(e.target.value)} />
        </>
      )}
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
      <div className="list">
        {finished && (
          <button type="button" className="row" disabled={busy} onClick={() => void unfinish()}>
            <RowIcon name="unfinish" />
            <span className="grow">{t('books.unfinish')}</span>
          </button>
        )}
        <button type="button" className="row danger" disabled={busy} onClick={() => void remove()}>
          <RowIcon name="delete" />
          <span className="grow">{t('books.delete')}</span>
        </button>
      </div>
    </form>
  );
}
