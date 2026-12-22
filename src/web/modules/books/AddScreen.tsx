import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { transition } from '../../core/transition.ts';
import { BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { BookCover, isCoverPhoto } from './BookCover.tsx';
import { CoverPhoto } from './CoverPhoto.tsx';
import { onList, queryKind } from './searchQuery.ts';
import { Scanner } from './Scanner.tsx';
import { countryOptions } from './countries.ts';
import { CountryPicker, type CountryChoice } from './CountryPicker.tsx';
import { PagesDial } from './PagesDial.tsx';
import { booksChanged, loadRegions, rememberFinished, takeLater, takeNext, type NextBook } from './data.ts';
import { addToList, nextOf, useReadingList } from './readingList.ts';
import { Bookmark } from './Bookmark.tsx';
import { PickSheet } from './PickSheet.tsx';
import { showToast } from '../../core/toast.tsx';
import { InfoGlyph } from '../../core/icons.tsx';
import { goToTab, openBook } from '../../core/navigate.ts';
import { RingPicker, StarInput } from './Rings.tsx';
import { NavBar } from '../../core/NavBar.tsx';
import type { Book, Regions } from './types.ts';

/** The book about to be started: from the search, a suggestion, or typed in (FR-BOOK-003). */
interface Draft {
  readonly title: string;
  readonly author: string;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  readonly own: boolean;
  /** FR-LIST-004: the reading list's entry it came from. */
  readonly entry?: string;
}

/** FR-LIST-003, FR-LIST-005: a book is started, kept for later, or was read already. */
type When = 'now' | 'later' | 'read';

/** A book from the reading list or a suggestion; one with only a title can still be named properly. */
const draftOf = (book: NextBook): Draft => ({
  title: book.title,
  author: book.author,
  coverUrl: book.coverUrl,
  isbn: book.isbn ?? null,
  own: book.entry !== undefined && !book.author && (!book.coverUrl || isCoverPhoto(book.coverUrl)) && !book.isbn,
  ...(book.entry === undefined ? {} : { entry: book.entry }),
});
const choiceOf = (book: NextBook | null): CountryChoice | null => (book?.ring && book.country ? { ring: book.ring, code: book.country } : null);

/** A search result (FR-BOOK-002). */
interface Found {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly year: number | null;
  readonly isbn: string | null;
}

const TITLE_MAX = 200;
const AUTHOR_MAX = 100;
const NOTE_MAX = 500;
/** As much of a typed title as a button names. */
const NAMED_MAX = 40;
/** FR-BOOK-009: at most one request per 300 ms of typing. */
const SEARCH_DELAY_MS = 300;

/** The answer shown; while a newer search runs, it stays until that one arrives. */
interface Answer {
  readonly results: readonly Found[];
  readonly failed: boolean;
  /** Nothing found, but a service did not answer. */
  readonly incomplete?: boolean;
}

/** FR-BOOK-014: a book the user's groups read, offered before any typing. */
interface Suggestion {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
}

/** The same words, written another way, are the same search. */
const searchKey = (query: string) => query.toLocaleLowerCase().replace(/\s+/gu, ' ').trim();

/**
 * The Add tab (T10): search a book library or enter a book oneself, choose its ring and
 * country, check or enter its pages, and start reading. As in the mockup's add sheet.
 */
export function AddScreen() {
  const { t, locale } = useI18n();
  // FR-STATUS-003: a book suggested on the Me screen arrives filled in.
  const [suggested] = useState(takeNext);
  const [step, setStep] = useState<'search' | 'details'>(suggested ? 'details' : 'search');
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [searching, setSearching] = useState(false);
  const answers = useRef(new Map<string, Answer>());
  const [draft, setDraft] = useState<Draft>(
    suggested ? draftOf(suggested) : { title: '', author: '', coverUrl: null, isbn: null, own: true },
  );
  // FR-BOOK-018: a photo of the cover: from one's groups, or the reader's own; null once taken away.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const coverUrl = photo === undefined ? draft.coverUrl : photo;
  const [ring, setRing] = useState<string | null>(suggested?.ring ?? null);
  const [country, setCountry] = useState<CountryChoice | null>(choiceOf(suggested));
  // FR-BOOK-017: always shown, filled in with what the book services know.
  const [pages, setPages] = useState<number | null>(suggested?.pages ?? null);
  const [foundPages, setFoundPages] = useState<number | 'waiting' | 'none'>(suggested && draftOf(suggested).own ? 'none' : 'waiting');
  // FR-LIST-003: "+ Add" at the reading list opens this screen to keep a book for later.
  const [later] = useState(takeLater);
  const [when, setWhen] = useState<When>(suggested?.read ? 'read' : later ? 'later' : 'now');
  const [note, setNote] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [review, setReview] = useState('');
  const list = useReadingList();
  const [picking, setPicking] = useState(false);
  const [regions, setRegions] = useState<Regions | null>(null);
  const [reading, setReading] = useState<readonly Book[]>([]);
  // FR-BOOK-009: all of the user's books, to mark results already on the list.
  const [mine, setMine] = useState<readonly (Book & { readonly isbn?: string | null })[]>([]);
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([]);
  const field = useRef<HTMLInputElement>(null);
  // FR-BOOK-013: the barcode scanner, open or not.
  const [scanning, setScanning] = useState(false);
  // FR-LIST-002: the ISBN just scanned: its book is offered to start or to keep.
  const [scanned, setScanned] = useState<string | null>(null);
  const [listed, setListed] = useState(0);
  // NFR-UX-009: the reading list asks again on a pull.
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const asked = useRef(0);

  useEffect(() => {
    let current = true;
    void loadRegions().then((loaded) => {
      if (current && loaded) setRegions(loaded);
    });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    void api<{ books: Book[] }>('GET', 'books/mine').then((result) => {
      if (!current || !result.ok) return;
      setMine(result.data.books);
      setReading(result.data.books.filter((b) => b.status === 'started'));
    });
    return () => {
      current = false;
    };
  }, [listed, refresh]);
  // FR-BOOK-014: what the groups read, before any typing.
  useEffect(() => {
    let current = true;
    void api<{ suggestions: Suggestion[] }>('GET', 'books/suggestions')
      .then((result) => current && result.ok && setSuggestions(result.data.suggestions))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [listed, refresh]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // FR-BOOK-017: looked up as soon as the book is chosen; what the reader entered meanwhile stays.
  const lookUp = step === 'details' && !draft.own ? draft : null;
  useEffect(() => {
    if (!lookUp) return undefined;
    let current = true;
    const query = new URLSearchParams({ title: lookUp.title, ...(lookUp.author ? { author: lookUp.author } : {}), ...(lookUp.isbn ? { isbn: lookUp.isbn } : {}) });
    void api<{ details: { pages?: number }; coverUrl?: string | null }>('GET', `books/details?${query.toString()}`)
      .then((result) => {
        if (!result.ok) return undefined;
        const { coverUrl: shared, details } = result.data;
        if (current && shared && !lookUp.coverUrl) setPhoto((chosen) => (chosen === undefined ? shared : chosen));
        return details.pages;
      })
      .catch(() => undefined)
      .then((found) => {
        if (!current) return;
        setFoundPages(found ?? 'none');
        if (found !== undefined) setPages((entered) => entered ?? found);
      });
    return () => {
      current = false;
    };
  }, [lookUp]);

  // FR-BOOK-002: searched shortly after typing stops; only the newest answer counts.
  const type = (value: string) => {
    setQuery(value);
    setNotice(null);
    clearTimeout(timer.current);
    const q = value.trim();
    asked.current++;
    // FR-BOOK-010: a mistyped ISBN is named at once and asks nobody.
    if (q.length < 2 || queryKind(q) === 'badIsbn') {
      setSearching(false);
      setAnswer(null);
      return;
    }
    // Asked before in this visit: shown at once.
    const known = answers.current.get(searchKey(q));
    if (known) {
      setSearching(false);
      setAnswer(known);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(() => {
      const ask = ++asked.current;
      const show = (next: Answer) => {
        if (!next.failed && !next.incomplete) answers.current.set(searchKey(q), next);
        if (ask !== asked.current) return;
        setAnswer(next);
        setSearching(false);
      };
      void api<Answer>('GET', `books/search?q=${encodeURIComponent(q)}`)
        .then((result) => show(result.ok ? result.data : { results: [], failed: true }))
        .catch(() => show({ results: [], failed: true }));
    }, SEARCH_DELAY_MS);
  };

  // FR-BOOK-012: the same words again, after a failure.
  const retry = () => {
    answers.current.delete(searchKey(query.trim()));
    type(query);
  };
  const clear = () => {
    type('');
    field.current?.focus();
  };
  // FR-BOOK-012: the words become the title; a number is kept as the book's ISBN instead.
  const ownBook = () => {
    const words = query.trim();
    const found = queryKind(words);
    choose({ title: found === 'text' ? words : '', author: '', coverUrl: null, isbn: found === 'isbn' ? words : null, own: true });
  };

  const choose = (next: Draft, known: NextBook | null = null) =>
    transition('forward', () => {
      setDraft(next);
      setPhoto(undefined);
      setRing(known?.ring ?? null);
      setCountry(choiceOf(known));
      setPages(known?.pages ?? null);
      if (known) setWhen('now');
      setNote('');
      setFoundPages(next.own ? 'none' : 'waiting');
      setError(null);
      setNotice(null);
      setStep('details');
    });
  const back = () => transition('back', () => setStep('search'));

  const countries = useMemo(() => (regions ? countryOptions(regions.rings, regions.countries, locale) : []), [regions, locale]);

  // While the services are still asked, the server can look the count up itself.
  const pagesMissing = pages === null && (draft.own || foundPages !== 'waiting');

  /** FR-LIST-003: on the reading list, with what is known; then back to the search. */
  async function keep(title: string, book: Partial<Draft> = {}) {
    if (busy || !title) return;
    setBusy(true);
    setError(null);
    const kept = await addToList({ title, author: book.author?.trim() || null, coverUrl: book.coverUrl ?? null, noCover: step === 'details' && photo === null, isbn: book.isbn ?? null, note: note.trim() || null });
    setBusy(false);
    if (typeof kept === 'string') {
      if (step === 'details') setError(kept === 'full' ? 'books.list.full' : 'books.error');
      else showToast(t(kept === 'full' ? 'books.list.full' : 'books.error'));
      return;
    }
    showToast(t('books.list.added'));
    setNote('');
    if (step === 'details')
      transition('back', () => {
        setStep('search');
        type('');
      });
    else type('');
  }

  // Left out, the server uses a photo from one's groups if there is one; null says none is wanted.
  const coverSent = photo === null ? null : (coverUrl ?? undefined);
  async function start(event: FormEvent) {
    event.preventDefault();
    const title = draft.title.trim();
    if (when === 'later') {
      await keep(title, { ...draft, coverUrl });
      return;
    }
    if (busy || !title || !ring || !country || pagesMissing) return;
    setBusy(true);
    setError(null);
    const author = draft.author.trim();
    const result = await api<{ error?: string; book?: Book }>('POST', 'books', {
      title,
      ring,
      ...(author ? { author } : {}),
      ...(coverSent === undefined ? {} : { coverUrl: coverSent }),
      ...(draft.isbn ? { isbn: draft.isbn } : {}),
      country: country.code,
      ...(pages !== null ? { pages } : {}),
      ...(draft.entry ? { listEntry: draft.entry } : {}),
      ...(when === 'read' ? { finished: { ...(rating !== null ? { rating } : {}), ...(review.trim() ? { review: review.trim() } : {}) } } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      // FR-BOOK-017: the services could not say after all.
      if (result?.data.error === 'pages_needed') {
        setFoundPages('none');
        return;
      }
      setError('books.error');
      return;
    }
    // FR-LIST-005: read already: celebrated on the profile like any finished book (FR-PROF-005).
    if (when === 'read' && result.data.book) {
      rememberFinished(result.data.book.id);
      booksChanged();
      goToTab('me');
      return;
    }
    booksChanged();
    transition('back', () => {
      setStep('search');
      setQuery('');
      setAnswer(null);
      setSearching(false);
      setNotice(t('books.started', { title }));
      setListed((n) => n + 1);
    });
  }

  if (step === 'details') {
    return (
      <form className="add-details" onSubmit={(e) => void start(e)} noValidate>
        <NavBar back={{ label: t('tab.add'), onClick: back }} title={when === 'read' ? t('books.list.readTitle') : when === 'later' ? t('books.list.keep') : draft.own ? t('books.ownTitle') : t('books.start')} />
        {!draft.entry && (
          <div className="segmented when" role="group" aria-label={t('books.list.when')}>
            {(['now', 'later'] as const).map((choice) => (
              <button key={choice} type="button" className={when === choice ? 'on' : undefined} aria-pressed={when === choice} onClick={() => setWhen(choice)}>
                {t(`books.list.when.${choice}`)}
              </button>
            ))}
          </div>
        )}
        {draft.own ? (
          <div className="chosen own-book">
            <CoverPhoto title={draft.title} ring={ring} coverUrl={coverUrl} onChange={setPhoto} />
            <div className="grow">
              <input
                className="field"
                aria-label={t('books.title')}
                placeholder={t('books.title')}
                value={draft.title}
                maxLength={TITLE_MAX}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                autoFocus
              />
              <input
                className="field"
                aria-label={t('books.author')}
                placeholder={t('books.author')}
                value={draft.author}
                maxLength={AUTHOR_MAX}
                onChange={(e) => setDraft({ ...draft, author: e.target.value })}
              />
            </div>
          </div>
        ) : (
          <div className="chosen">
            {draft.coverUrl && !isCoverPhoto(draft.coverUrl) ? <BookCover title={draft.title} ring={ring} coverUrl={draft.coverUrl} /> : <CoverPhoto title={draft.title} ring={ring} coverUrl={coverUrl} onChange={setPhoto} />}
            <span className="grow">
              <b>{draft.title}</b>
              {draft.author && <span className="sub">{draft.author}</span>}
            </span>
          </div>
        )}

        {when === 'later' ? (
          <>
            <input className="field" aria-label={t('books.list.note')} placeholder={t('books.list.noteHint')} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
            <p className="section-footer">{t('books.list.laterHelp')}</p>
          </>
        ) : (
          <>
            <p className="section-title">{t('books.ringQuestion')}</p>
            <RingPicker
              rings={regions?.rings ?? []}
              value={ring}
              onChange={(r) => {
                setRing(r);
                // A country stays when the new ring offers it too (e.g. Turkey in Europe and Asia).
                setCountry((current) => (current && regions?.countries[r]?.includes(current.code) ? { ring: r, code: current.code } : null));
              }}
            />

            <p className="section-title">{t('books.where')}</p>
            <CountryPicker
              options={countries}
              rings={regions?.rings ?? []}
              ring={ring}
              value={country}
              onChange={(choice) => {
                setCountry(choice);
                // Chosen from a ring's list, the country also chooses that ring.
                if (choice) setRing(choice.ring);
              }}
            />
            <p className="section-footer">{t('books.whereHelp')}</p>

            <p className="section-title">{t('books.pages')}</p>
            <PagesDial value={pages} onChange={setPages} />
            <p className="section-footer" role="status">
              {t(draft.own ? 'books.pages.helpOwn' : foundPages === 'waiting' ? 'books.pages.waiting' : foundPages === 'none' ? 'books.pages.help' : 'books.pages.found', { count: foundPages })}
            </p>

            {when === 'read' && (
              <>
                <p className="section-title">{t('books.rating')}</p>
                <StarInput value={rating} onChange={setRating} />
                <textarea className="field" rows={3} maxLength={500} aria-label={t('books.review')} placeholder={t('books.review')} value={review} onChange={(e) => setReview(e.target.value)} />
              </>
            )}
          </>
        )}

        <button type="submit" className="primary" disabled={busy || !draft.title.trim() || (when !== 'later' && (!ring || !country || pagesMissing))}>
          {t(when === 'later' ? 'books.list.keep' : when === 'read' ? 'books.finish' : 'books.start')}
        </button>
        <div role="alert" className="error">
          {error ? t(error) : null}
        </div>
      </form>
    );
  }

  const typed = query.trim();
  const kind = typed.length >= 2 ? queryKind(typed) : 'text';
  const results = answer?.results ?? [];
  const inHand = scanned !== null && scanned === typed && results.length === 1 ? results[0] : undefined;
  const nothing = !searching && answer !== null && results.length === 0;

  return (
    <>
      {/* FR-BOOK-009: the search field, a Liquid Glass capsule like the bar's controls (NFR-UI-007). */}
      <div className="search-bar glass" role="search">
        <svg className="search-glass" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L20 20" />
        </svg>
        <input
          ref={field}
          type="search"
          enterKeyHint="search"
          aria-label={t('books.search')}
          placeholder={t('books.searchPlaceholder')}
          value={query}
          maxLength={TITLE_MAX}
          onChange={(e) => type(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {searching && answer !== null && <span className="search-spin" role="status" aria-label={t('books.searching')} />}
        {query && (
          <button type="button" className="search-clear" aria-label={t('books.searchClear')} onClick={clear}>
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
        {/* FR-BOOK-013: scan the barcode on the back. */}
        <button type="button" className="search-scan" aria-label={t('books.scan.open')} onClick={() => setScanning(true)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8V5a2 2 0 012-2h3M16 3h3a2 2 0 012 2v3M21 16v3a2 2 0 01-2 2h-3M8 21H5a2 2 0 01-2-2v-3M7 8v8M10 8v8M13 8v8M17 8v8" />
          </svg>
        </button>
      </div>
      {scanning && (
        <Scanner
          onClose={() => setScanning(false)}
          onIsbn={(isbn) => {
            setScanning(false);
            setScanned(isbn);
            type(isbn);
          }}
        />
      )}

      {/* FR-BOOK-010: an ISBN or DOI is recognised; a wrong check digit is named. */}
      {kind === 'isbn' && <p className="search-badge ok">{t('books.isbnFound')}</p>}
      {kind === 'doi' && <p className="search-badge ok">{t('books.doiFound')}</p>}
      {kind === 'badIsbn' && (
        <p className="search-badge bad" role="alert">
          {t('books.isbnBad')}
        </p>
      )}

      {/* FR-BOOK-014: before any typing, what the groups read, and a tip. */}
      {typed.length < 2 && (
        <>
          {/* FR-LIST-004: one's own reading list comes first. */}
          {list && list.entries.length > 0 && (
            <section aria-labelledby="from-list">
              <div className="title-row">
                <p className="section-title" id="from-list">
                  {t('books.list.from')}
                </p>
                {list.entries.length > 1 && (
                  <button type="button" className="link" onClick={() => setPicking(true)}>
                    {t('books.list.pick')}
                  </button>
                )}
              </div>
              <div className="suggest-covers">
                {list.entries.map((entry) => (
                  <button key={entry.id} type="button" className="suggest" onClick={() => choose(draftOf(nextOf(entry)), nextOf(entry))}>
                    <BookCover title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} />
                    <span className="suggest-title">{entry.title}</span>
                  </button>
                ))}
              </div>
              {picking && (
                <PickSheet
                  entries={list.entries}
                  rings={list.rings}
                  onClose={() => setPicking(false)}
                  onStart={(entry) => {
                    setPicking(false);
                    choose(draftOf(nextOf(entry)), nextOf(entry));
                  }}
                />
              )}
            </section>
          )}
          {suggestions.length > 0 && (
            <section aria-labelledby="read-in-groups">
              <p className="section-title" id="read-in-groups">
                {t('books.fromGroups')}
              </p>
              <div className="suggest-covers">
                {suggestions.map((book) => (
                  <div key={`${book.title}|${book.author ?? ''}`} className="cover-cell">
                    <button type="button" className="suggest" onClick={() => choose({ title: book.title, author: book.author ?? '', coverUrl: book.coverUrl, isbn: null, own: false })}>
                      <BookCover title={book.title} coverUrl={book.coverUrl} />
                      <span className="suggest-title">{book.title}</span>
                    </button>
                    <Bookmark book={book} />
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="sub search-tip">{t('books.searchTip')}</p>
        </>
      )}

      {searching && answer === null && (
        <Skeleton className="results">
          <BoneList count={3} lead="cover" />
        </Skeleton>
      )}
      {inHand && (
        <div className="card scanned">
          <div className="chosen">
            <BookCover title={inHand.title} coverUrl={inHand.coverUrl} />
            <span className="grow">
              <b>{inHand.title}</b>
              <span className="sub">{[inHand.author, inHand.year].filter(Boolean).join(' · ')}</span>
              {onList(inHand, mine) && <span className="on-list">{t('books.onList')}</span>}
            </span>
          </div>
          {/* Reading it now comes first; keeping it for later is the second choice. */}
          <button type="button" className="primary" onClick={() => choose({ title: inHand.title, author: inHand.author ?? '', coverUrl: inHand.coverUrl, isbn: inHand.isbn, own: false })}>
            {t('books.list.startNow')}
          </button>
          {!onList(inHand, mine) && <Bookmark book={inHand} big />}
        </div>
      )}
      {results.length > 0 && !inHand && (
        <>
          <p className="section-title">{results.length === 1 ? t('books.resultOne') : t('books.results', { count: results.length })}</p>
          <div className={`list results${searching ? ' stale' : ''}`} aria-busy={searching}>
            {results.map((found, index) => (
              <div key={index} className="result-row">
                <button
                  type="button"
                  className="row"
                  onClick={() => choose({ title: found.title, author: found.author ?? '', coverUrl: found.coverUrl, isbn: found.isbn, own: false })}
                >
                  <BookCover title={found.title} coverUrl={found.coverUrl} />
                  <span className="grow">
                    <b>{found.title}</b>
                    <span className="sub">{[found.author, found.year].filter(Boolean).join(' · ')}</span>
                    {onList(found, mine) && <span className="on-list">{t('books.onList')}</span>}
                  </span>
                </button>
                {!onList(found, mine) && <Bookmark book={found} />}
                {/* FR-PAGE-001: the book's page, before starting it. */}
                <button
                  type="button"
                  className="info"
                  aria-label={t('books.page.open', { title: found.title })}
                  onClick={() => openBook({ title: found.title, author: found.author, isbn: found.isbn, coverUrl: found.coverUrl })}
                >
                  <InfoGlyph />
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {/* FR-BOOK-012: nothing found, or the search is down: the own entry, prefilled; after a failure also "Try again". */}
      {nothing && (
        <div className="empty-state search-empty" role={answer.failed ? 'alert' : undefined}>
          <p className="sub">{answer.failed ? t('books.searchFailed') : t(answer.incomplete ? 'books.nothingIncomplete' : kind === 'isbn' ? 'books.nothingIsbn' : 'books.nothingFor', { query: typed })}</p>
          <div className="search-actions">
            {(answer.failed || answer.incomplete) && (
              <button type="button" className="nav-action glass" onClick={retry}>
                {t('books.retry')}
              </button>
            )}
            <button type="button" className="nav-action glass" onClick={ownBook}>
              {kind === 'text' ? t('books.ownNamed', { title: typed.length > NAMED_MAX ? `${typed.slice(0, NAMED_MAX).trimEnd()}…` : typed }) : t('books.ownPlain')}
            </button>
          </div>
        </div>
      )}
      {/* FR-LIST-003: the words as they are, for a book no service knows. */}
      {typed.length >= 2 && kind === 'text' && !searching && (
        <div className="list keep-words">
          <button type="button" className="row" disabled={busy} onClick={() => void keep(typed)}>
            <span className="grow">
              <b>{t('books.list.words')}</b>
              <span className="sub">{t('books.list.wordsSub', { title: typed })}</span>
            </span>
            <span className="link">{t('books.list.wordsAdd')}</span>
          </button>
        </div>
      )}
      {!nothing && (
        <button type="button" className="link own" onClick={ownBook}>
          {t('books.own')}
        </button>
      )}
      <div role="status" className="notice-line">
        {notice}
      </div>
      {reading.length > 0 && (
        <>
          <p className="section-title">{t('books.readingNow')}</p>
          <div className="list">
            {reading.map((book) => (
              <div className="row" key={book.id}>
                <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
                <span className="grow">
                  <b className="one">{book.title}</b>
                  <span className="sub">{[book.author, t(`books.ring.${book.ring}`)].filter(Boolean).join(' · ')}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
