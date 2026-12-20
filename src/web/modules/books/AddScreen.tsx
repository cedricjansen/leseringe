import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { transition } from '../../core/transition.ts';
import { BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { BookCover } from './BookCover.tsx';
import { countryOptions } from './countries.ts';
import { CountryPicker, type CountryChoice } from './CountryPicker.tsx';
import { booksChanged, loadRegions, onNextOffered, takeNext } from './data.ts';
import { InfoGlyph } from '../../core/icons.tsx';
import { openBook } from '../../core/navigate.ts';
import { RingPicker } from './Rings.tsx';
import { NavBar } from '../../core/NavBar.tsx';
import type { Book, Regions } from './types.ts';

/** The book about to be started: from the search, a suggestion, or typed in (FR-BOOK-003). */
interface Draft {
  readonly title: string;
  readonly author: string;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  readonly own: boolean;
}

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
const SEARCH_DELAY_MS = 250;

/** The answer shown; while a newer search runs, it stays until that one arrives. */
interface Answer {
  readonly results: readonly Found[];
  readonly failed: boolean;
}

/** The same words, written another way, are the same search. */
const searchKey = (query: string) => query.toLocaleLowerCase().replace(/\s+/gu, ' ').trim();

/**
 * The Add tab (T10): search a book library or enter a book oneself, choose its ring and, if
 * wanted, a country, and start reading. As in the mockup's add sheet.
 */
export function AddScreen() {
  const { t, language } = useI18n();
  // FR-STATUS-003: a book suggested on the Me screen arrives filled in.
  const [suggested] = useState(takeNext);
  const [step, setStep] = useState<'search' | 'details'>(suggested ? 'details' : 'search');
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [searching, setSearching] = useState(false);
  const answers = useRef(new Map<string, Answer>());
  const [draft, setDraft] = useState<Draft>(
    suggested ? { title: suggested.title, author: suggested.author, coverUrl: suggested.coverUrl, isbn: suggested.isbn ?? null, own: false } : { title: '', author: '', coverUrl: null, isbn: null, own: true },
  );
  const [ring, setRing] = useState<string | null>(null);
  const [country, setCountry] = useState<CountryChoice | null>(null);
  const [regions, setRegions] = useState<Regions | null>(null);
  const [reading, setReading] = useState<readonly Book[]>([]);
  const [listed, setListed] = useState(0);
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
      if (current && result.ok) setReading(result.data.books.filter((b) => b.status === 'started'));
    });
    return () => {
      current = false;
    };
  }, [listed]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // FR-BOOK-002: searched shortly after typing stops; only the newest answer counts.
  const type = (value: string) => {
    setQuery(value);
    setNotice(null);
    clearTimeout(timer.current);
    const q = value.trim();
    asked.current++;
    if (q.length < 2) {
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
        if (!next.failed) answers.current.set(searchKey(q), next);
        if (ask !== asked.current) return;
        setAnswer(next);
        setSearching(false);
      };
      void api<{ results: Found[]; failed: boolean }>('GET', `books/search?q=${encodeURIComponent(q)}`)
        .then((result) => show(result.ok ? result.data : { results: [], failed: true }))
        .catch(() => show({ results: [], failed: true }));
    }, SEARCH_DELAY_MS);
  };

  const choose = (next: Draft) =>
    transition('forward', () => {
      setDraft(next);
      setRing(null);
      setCountry(null);
      setError(null);
      setNotice(null);
      setStep('details');
    });
  const back = () => transition('back', () => setStep('search'));

  // FR-PAGE-006: "Read this too" on a book's page opened over this screen.
  useEffect(
    () =>
      onNextOffered(() => {
        const offered = takeNext();
        if (offered) choose({ title: offered.title, author: offered.author, coverUrl: offered.coverUrl, isbn: offered.isbn ?? null, own: false });
      }),
    // choose only sets state; listening once is enough.
    [],
  );

  const countries = useMemo(() => (regions ? countryOptions(regions.rings, regions.countries, language) : []), [regions, language]);

  async function start(event: FormEvent) {
    event.preventDefault();
    const title = draft.title.trim();
    if (busy || !title || !ring) return;
    setBusy(true);
    setError(null);
    const author = draft.author.trim();
    const result = await api('POST', 'books', {
      title,
      ring,
      ...(author ? { author } : {}),
      ...(draft.coverUrl ? { coverUrl: draft.coverUrl } : {}),
      ...(draft.isbn ? { isbn: draft.isbn } : {}),
      ...(country ? { country: country.code } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError('books.error');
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
        <NavBar back={{ label: t('tab.add'), onClick: back }} title={draft.own ? t('books.ownTitle') : t('books.start')} />
        {draft.own ? (
          <>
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
          </>
        ) : (
          <div className="chosen">
            <BookCover title={draft.title} ring={ring} coverUrl={draft.coverUrl} />
            <span className="grow">
              <b>{draft.title}</b>
              {draft.author && <span className="sub">{draft.author}</span>}
            </span>
          </div>
        )}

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

        <button type="submit" className="primary" disabled={busy || !ring || !draft.title.trim()}>
          {t('books.start')}
        </button>
        <div role="alert" className="error">
          {error ? t(error) : null}
        </div>
      </form>
    );
  }

  return (
    <>
      <input
        className="field"
        type="search"
        enterKeyHint="search"
        aria-label={t('books.search')}
        placeholder={t('books.search')}
        value={query}
        maxLength={TITLE_MAX}
        onChange={(e) => type(e.target.value)}
        autoComplete="off"
      />
      {searching && !answer?.results.length && (
        <Skeleton className="results">
          <BoneList count={3} lead="cover" />
        </Skeleton>
      )}
      {answer && answer.results.length > 0 && (
        <div className={`list results${searching ? ' stale' : ''}`} aria-busy={searching}>
          {answer.results.map((found, index) => (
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
                </span>
              </button>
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
      )}
      {!searching && answer && answer.results.length === 0 && <p className="sub hint">{t(answer.failed ? 'books.searchFailed' : 'books.noResults')}</p>}
      <button type="button" className="link own" onClick={() => choose({ title: query.trim(), author: '', coverUrl: null, isbn: null, own: true })}>
        {t('books.own')}
      </button>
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
