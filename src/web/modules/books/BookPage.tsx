import { countryNames } from '../../core/locale.ts';
import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { Avatar } from '../../core/avatar.tsx';
import { ALL_GROUPS } from '../../core/groupChoice.ts';
import { useI18n } from '../../core/i18n.ts';
import type { BookPageProps } from '../../core/module.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { openPerson, type BookRef } from '../../core/navigate.ts';
import { PersonPhoto } from '../../core/PersonPage.tsx';
import { useGroupSwitcher, usePersonViews, useSession } from '../../core/session.ts';
import { Bone, BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { BookCover } from './BookCover.tsx';
import { CoverPhoto } from './CoverPhoto.tsx';
import { booksChanged } from './data.ts';
import { showToast } from '../../core/toast.tsx';
import { Bookmark } from './Bookmark.tsx';
import { flagOf } from './countries.ts';
import { Thread, type EntryRef } from './Comments.tsx';
import { Review } from './Review.tsx';
import { shopLinks } from './shops.ts';
import { StarLine } from './Rings.tsx';

/** FR-PAGE-004: someone in the chosen group who reads or has read the book. */
interface Reader {
  readonly bookId: string;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly status: 'started' | 'finished';
  readonly ring: string;
  readonly country: string | null;
  readonly rating: number | null;
  readonly review: string | null;
  /** FR-COMMENT-003: comments the viewer may see on each of the reader's entries. */
  readonly comments: { readonly started: number; readonly finished: number };
}

interface Page {
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly isbn: string | null;
  readonly rating: { readonly average: number; readonly count: number } | null;
  readonly readers: readonly Reader[];
  readonly mine: { readonly bookId: string; readonly status: 'started' | 'finished' } | null;
  /** FR-LIST-008: who else wants to read it. */
  readonly wanted: readonly { readonly id: string; readonly displayName: string }[];
}

/** FR-PAGE-002: every field may be missing; missing ones are left out. */
interface Details {
  readonly year?: number;
  readonly publisher?: string;
  readonly pages?: number;
  readonly language?: string;
  readonly isbn?: string;
  readonly description?: readonly string[];
  readonly subjects?: readonly string[];
}

/** The address of the page's data: by entry, or by the search result's title, author and ISBN. */
function source(book: BookRef, what: 'page' | 'details', group: string): string {
  if ('bookId' in book) return `books/${encodeURIComponent(book.bookId)}/${what}${what === 'page' ? `?group=${encodeURIComponent(group)}` : ''}`;
  const query = new URLSearchParams({ title: book.title });
  if (book.author) query.set('author', book.author);
  if (book.isbn) query.set('isbn', book.isbn);
  if (book.coverUrl) query.set('coverUrl', book.coverUrl);
  if (what === 'page') query.set('group', group);
  return `books/${what}?${query.toString()}`;
}

/** Text in the language of the app: a language's or a country's name. */
function named(locale: string, type: 'language' | 'region', code: string): string {
  try {
    return (type === 'region' ? countryNames(locale) : new Intl.DisplayNames([locale], { type })).of(code) ?? code;
  } catch {
    return code;
  }
}

/** FR-COMMENT-003: the entries with comments, after the one that takes new comments. */
function conversationOf(readers: readonly Reader[], first: Reader | undefined): [EntryRef, ...EntryRef[]] | null {
  if (!first) return null;
  const home: EntryRef = { bookId: first.bookId, kind: first.status === 'started' ? 'started' : 'finished', owner: first.user };
  const others = readers.flatMap((reader) =>
    (['started', 'finished'] as const)
      .filter((kind) => reader.comments[kind] > 0 && !(reader.bookId === home.bookId && kind === home.kind))
      .map((kind): EntryRef => ({ bookId: reader.bookId, kind, owner: reader.user })),
  );
  return [home, ...others];
}

/**
 * FR-PAGE-001 to FR-PAGE-004, FR-PAGE-006: a book's page: its details, the stars and reviews of
 * the chosen group (FR-GROUP-004), who reads or read it, and "Read this too".
 */
export function BookPage({ book, back }: BookPageProps) {
  const { t, language, locale } = useI18n();
  const { user } = useSession();
  const groups = useGroupSwitcher();
  const person = usePersonViews();
  const [group, setGroup] = useState<string | null>(groups ? null : ALL_GROUPS);
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState<Details | null>(null);
  const [more, setMore] = useState(false);
  // NFR-UX-009: a pull to refresh asks for the page again (the details change seldom).
  const refresh = useRefresh();
  const [changes, setChanges] = useState(0);
  const changeCover = async (bookId: string, coverUrl: string | null) => {
    const result = await api('PUT', `books/${bookId}/cover`, { coverUrl }).catch(() => null);
    if (!result?.ok) {
      showToast(t('books.cover.failed'));
      return;
    }
    setChanges((n) => n + 1);
    booksChanged();
  };

  // The addresses, not the book object, decide when to ask again.
  const pageUrl = group === null ? null : source(book, 'page', group);
  const detailsUrl = source(book, 'details', ALL_GROUPS);
  useEffect(() => {
    if (pageUrl === null) return undefined;
    let current = true;
    void api<{ page: Page }>('GET', pageUrl)
      .then((result) => {
        if (!current) return;
        setPage(result.ok ? result.data.page : null);
        setFailed(!result.ok);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [pageUrl, refresh, changes]);

  // FR-PAGE-002: the details come from the book services, after the page itself.
  useEffect(() => {
    let current = true;
    void api<{ details: Details }>('GET', detailsUrl)
      .then((result) => current && setDetails(result.ok ? result.data.details : {}))
      .catch(() => current && setDetails({}));
    return () => {
      current = false;
    };
  }, [detailsUrl]);

  const title = page?.title ?? ('title' in book ? book.title : '');

  // FR-PAGE-004, FR-PROF-007: a reader's profile opens over the page.
  const onPerson = (who: Reader['user']) => openPerson(who, title);

  const average = page?.rating ? page.rating.average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
  const facts: [string, string][] = details
    ? [
        ...(details.publisher ? [[t('books.page.publisher'), details.publisher] as [string, string]] : []),
        ...(details.year ? [[t('books.page.year'), String(details.year)] as [string, string]] : []),
        ...(details.pages ? [[t('books.page.pages'), details.pages.toLocaleString(locale)] as [string, string]] : []),
        ...(details.language ? [[t('books.page.language'), named(locale, 'language', details.language)] as [string, string]] : []),
        ...((page?.isbn ?? details.isbn) ? [[t('books.page.isbn'), (page?.isbn ?? details.isbn) as string] as [string, string]] : []),
      ]
    : [];
  const description = details?.description ?? [];
  // The entry the page was opened from.
  const whose = 'bookId' in book ? page?.readers.find((reader) => reader.bookId === book.bookId) : undefined;

  const conversation = page ? conversationOf(page.readers, whose ?? page.readers.find((reader) => reader.user.id === user.id) ?? page.readers[0]) : null;

  return (
    <div className="book-page">
      <NavBar back={back} title={title} />
      {groups && <groups.Switcher value={group} onChange={setGroup} allowAll />}
      {failed && (
        <p className="error" role="alert">
          {t('books.page.error')}
        </p>
      )}
      {!failed && !page && (
        <Skeleton>
          <div className="book-head">
            <Bone shape="cover" />
            <Bone shape="title" />
            <Bone shape="short" />
          </div>
          <BoneList count={2} lead="avatar" />
        </Skeleton>
      )}
      {page && (
        <>
          <section className="book-head" aria-label={page.title}>
            {/* FR-BOOK-018: one's own book can have a photo as its cover, also in place of one it has. */}
            {page.mine ? (
              <CoverPhoto title={page.title} ring={null} coverUrl={page.coverUrl} large onChange={(coverUrl) => void changeCover(page.mine?.bookId ?? '', coverUrl)} />
            ) : (
              <BookCover title={page.title} coverUrl={page.coverUrl} large />
            )}
            <h2>{page.title}</h2>
            {page.author && <p className="sub">{page.author}</p>}
            <p className="book-rating">
              {average !== null && page.rating ? (
                <>
                  <span className="star-line" aria-hidden="true">
                    ★
                  </span>{' '}
                  <b>{average}</b>{' '}
                  <span className="sub">{t(page.rating.count === 1 ? 'books.page.ratingOne' : 'books.page.ratings', { count: page.rating.count })}</span>
                </>
              ) : (
                <span className="sub">{t('books.page.noRatings')}</span>
              )}
            </p>
            {/* FR-LIST-002: for a book one has not started; whose page it is, is remembered. */}
            {!page.mine && (
              <Bookmark
                words
                book={{ title: page.title, author: page.author, coverUrl: page.coverUrl, isbn: page.isbn, ring: whose?.ring ?? null, country: whose?.country ?? null, pages: details?.pages ?? null }}
                from={whose?.user.id}
              />
            )}
            {page.wanted.length > 0 && (
              <p className="sub">
                {t(page.wanted.length === 1 ? 'books.list.alsoOne' : 'books.list.also', { names: new Intl.ListFormat(locale).format(page.wanted.map((person) => person.displayName)) })}
              </p>
            )}
            {/* One's own entry is named (FR-PAGE-006, "Read this too", was withdrawn). */}
            {page.mine && <p className="sub">{t(page.mine.status === 'started' ? 'books.page.youRead' : 'books.page.youFinished')}</p>}
          </section>

          <p className="section-title">{t('books.page.readers')}</p>
          {page.readers.length === 0 ? (
            <div className="list">
              <div className="row sub">{t('books.page.noReaders')}</div>
            </div>
          ) : (
            <div className="list readers">
              {page.readers.map((reader) => {
                const you = reader.user.id === user.id;
                const inner = (
                  <>
                    {you ? <PersonPhoto user={reader.user} /> : <Avatar user={reader.user} />}
                    <span className="grow">
                      <b>{you ? t('books.page.you', { name: reader.user.displayName }) : reader.user.displayName}</b>
                      <span className="sub">
                        {[
                          t(reader.status === 'started' ? 'books.page.reading' : 'books.page.finished'),
                          t(`books.ring.${reader.ring}`),
                          reader.country ? `${flagOf(reader.country)} ${named(locale, 'region', reader.country)}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {reader.rating !== null && <StarLine rating={reader.rating} />}
                    </span>
                  </>
                );
                return (
                  <div key={reader.bookId} className="reader-entry">
                    {person && !you ? (
                      <button type="button" className="row reader" onClick={() => onPerson(reader.user)}>
                        {inner}
                      </button>
                    ) : (
                      <div className="row reader">{inner}</div>
                    )}
                    {/* Beside the row, not in it: "Read more" is a button of its own (FR-BOOK-019). */}
                    {reader.review && <Review text={reader.review} />}
                  </div>
                );
              })}
            </div>
          )}

          {/* FR-COMMENT-003: the comments on every entry about this book, as one conversation. */}
          {conversation && (
            <>
              <p className="section-title">{t('books.comments.title')}</p>
              <div className="card page-thread">
                <Thread entries={conversation} all {...(person ? { onPerson } : {})} />
              </div>
            </>
          )}

          {/* FR-PAGE-002, NFR-UX-003: the details come from the book services; meanwhile their shapes show. */}
          {details === null && (
            <Skeleton className="details-loading">
              <p className="section-title">{t('books.page.about')}</p>
              <div className="card book-about">
                <Bone />
                <Bone />
                <Bone />
                <Bone shape="short" />
              </div>
              <div className="chips">
                <Bone shape="pill" />
                <Bone shape="pill" />
                <Bone shape="pill" />
              </div>
              <p className="section-title">{t('books.page.details')}</p>
              <BoneList count={3} end="short" />
            </Skeleton>
          )}
          {description.length > 0 && (
            <>
              <p className="section-title">{t('books.page.about')}</p>
              <div className="card book-about">
                <div className={more ? undefined : 'clamped'}>
                  {description.map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                </div>
                <button type="button" className="link" aria-expanded={more} onClick={() => setMore((m) => !m)}>
                  {t(more ? 'books.page.less' : 'books.page.more')}
                </button>
              </div>
            </>
          )}
          {details?.subjects && (
            <ul className="chips" aria-label={t('books.page.subjects')}>
              {details.subjects.map((subject) => (
                <li key={subject} className="chip">
                  {subject}
                </li>
              ))}
            </ul>
          )}
          {facts.length > 0 && (
            <>
              <p className="section-title">{t('books.page.details')}</p>
              <dl className="list facts">
                {facts.map(([label, value]) => (
                  <div className="row" key={label}>
                    <dt className="grow">{label}</dt>
                    <dd className="sub">{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}

          {/* FR-PAGE-005: plain links that open outside the app; the app never asks the shops. */}
          <p className="section-title">{t('books.page.shops')}</p>
          <div className="list shops">
            {shopLinks({ title: page.title, author: page.author, isbn: page.isbn ?? details?.isbn ?? null }, language, navigator.languages).map((shop) => (
              <a key={shop.name} className="row" href={shop.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={t('books.page.shop', { shop: shop.name })}>
                <span className="grow">{shop.name}</span>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
                </svg>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
