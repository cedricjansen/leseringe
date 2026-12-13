import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { transition } from '../../core/transition.ts';
import { BookCover } from './BookCover.tsx';

/** A search result (FR-BOOK-002). */
interface Found {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly year: number | null;
}

export interface Book {
  readonly id: string;
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: string;
  readonly country: string | null;
  readonly status: 'started' | 'finished';
}

interface Regions {
  readonly rings: readonly string[];
  readonly countries: Readonly<Record<string, readonly string[]>>;
}

const TITLE_MAX = 200;
const AUTHOR_MAX = 100;
const SEARCH_DELAY_MS = 400;

/** Countries of a ring, by name in the reader's language (FR-MAP-005). */
export function countryOptions(codes: readonly string[], language: string): { code: string; name: string }[] {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([language], { type: 'region' });
  } catch {
    names = null;
  }
  return codes
    .map((code) => ({ code, name: names?.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, language));
}

type Search = { state: 'idle' } | { state: 'busy' } | { state: 'done'; results: readonly Found[]; failed: boolean };

/**
 * The Add tab (T10): search a book library or enter a book oneself, choose its ring and, if
 * wanted, a country, and start reading. As in the mockup's add sheet.
 */
export function AddScreen() {
  const { t, language } = useI18n();
  const [step, setStep] = useState<'search' | 'details'>('search');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<Search>({ state: 'idle' });
  const [draft, setDraft] = useState<{ title: string; author: string; coverUrl: string | null; own: boolean }>({ title: '', author: '', coverUrl: null, own: true });
  const [ring, setRing] = useState<string | null>(null);
  const [country, setCountry] = useState('');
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
    void api<Regions>('GET', 'books/regions').then((result) => {
      if (current && result.ok) setRegions(result.data);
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
    if (q.length < 2) {
      asked.current++;
      setSearch({ state: 'idle' });
      return;
    }
    setSearch({ state: 'busy' });
    timer.current = setTimeout(() => {
      const ask = ++asked.current;
      void api<{ results: Found[]; failed: boolean }>('GET', `books/search?q=${encodeURIComponent(q)}`)
        .then((result) => {
          if (ask !== asked.current) return;
          setSearch(result.ok ? { state: 'done', results: result.data.results, failed: result.data.failed } : { state: 'done', results: [], failed: true });
        })
        .catch(() => ask === asked.current && setSearch({ state: 'done', results: [], failed: true }));
    }, SEARCH_DELAY_MS);
  };

  const choose = (next: { title: string; author: string; coverUrl: string | null; own: boolean }) =>
    transition('forward', () => {
      setDraft(next);
      setRing(null);
      setCountry('');
      setError(null);
      setNotice(null);
      setStep('details');
    });
  const back = () => transition('back', () => setStep('search'));

  const countries = useMemo(() => (ring && regions ? countryOptions(regions.countries[ring] ?? [], language) : []), [ring, regions, language]);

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
      ...(country ? { country } : {}),
    }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError('books.error');
      return;
    }
    transition('back', () => {
      setStep('search');
      setQuery('');
      setSearch({ state: 'idle' });
      setNotice(t('books.started', { title }));
      setListed((n) => n + 1);
    });
  }

  if (step === 'details') {
    return (
      <form className="add-details" onSubmit={(e) => void start(e)} noValidate>
        <button type="button" className="link back" onClick={back}>
          ‹ {t('books.back')}
        </button>
        {draft.own ? (
          <>
            <h2>{t('books.ownTitle')}</h2>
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
        <div className="pick" role="radiogroup" aria-label={t('books.ringQuestion')}>
          {(regions?.rings ?? []).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={ring === r}
              className={`pick-${r}${ring === r ? ' on' : ''}`}
              onClick={() => {
                setRing(r);
                setCountry('');
              }}
            >
              <i aria-hidden="true" />
              {t(`books.ring.${r}`)}
            </button>
          ))}
        </div>

        {ring && (
          <>
            <p className="section-title">{t('books.where')}</p>
            <select className="field" aria-label={t('books.where')} value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">{t('books.noCountry')}</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            <p className="section-footer">{t('books.whereHelp')}</p>
          </>
        )}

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
      {search.state === 'busy' && <p className="sub hint">{t('books.searching')}</p>}
      {search.state === 'done' && search.results.length > 0 && (
        <div className="list results">
          {search.results.map((found, index) => (
            <button
              key={index}
              type="button"
              className="row"
              onClick={() => choose({ title: found.title, author: found.author ?? '', coverUrl: found.coverUrl, own: false })}
            >
              <BookCover title={found.title} coverUrl={found.coverUrl} />
              <span className="grow">
                <b>{found.title}</b>
                <span className="sub">{[found.author, found.year].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {search.state === 'done' && search.results.length === 0 && <p className="sub hint">{t(search.failed ? 'books.searchFailed' : 'books.noResults')}</p>}
      <button type="button" className="link own" onClick={() => choose({ title: query.trim(), author: '', coverUrl: null, own: true })}>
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
