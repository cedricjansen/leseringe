import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { BookCover } from './BookCover.tsx';
import { Bookmark } from './Bookmark.tsx';
import { openBook } from '../../core/navigate.ts';
import { momentOf } from './celebration.ts';
import { Celebration } from './Celebration.tsx';
import { loadProfile } from './data.ts';
import { Rings, StarLine } from './Rings.tsx';
import type { Book, Profile } from './types.ts';
import { RINGS } from './types.ts';
import { Bone, BoneList, Skeleton } from '../../core/Skeleton.tsx';

/**
 * FR-PROF-001: a profile: the season's rings, the books being read and the books finished in
 * the season. Earlier seasons can be looked at (FR-SEASON-001). With `onOpen`, books can be tapped.
 */
export function ProfileView({
  userId,
  celebrate = null,
  changes = 0,
  onOpen,
  whenNotReading,
  upNext,
}: {
  readonly userId: string;
  /** FR-PROF-005: the book just finished, celebrated once. */
  readonly celebrate?: string | null;
  /** Counts the changes to the books; each asks for the profile again. */
  readonly changes?: number;
  readonly onOpen?: (book: Book) => void;
  /** FR-STATUS-003: shown in place of "Reading now" while nothing is being read. */
  readonly whenNotReading?: ReactNode;
  /** FR-LIST-001: the reading list, between the books being read and the finished ones. */
  readonly upNext?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const [season, setSeason] = useState<number | null>(null);
  // NFR-UX-009: a pull to refresh asks again.
  const refresh = useRefresh();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  // FR-PROF-005: how far the party for a finished book has come.
  const [party, setParty] = useState<{ readonly id: string | null; readonly ring: boolean; readonly book: boolean; readonly over: boolean }>({ id: null, ring: false, book: false, over: false });

  useEffect(() => {
    let current = true;
    void loadProfile(userId, season).then((loaded) => {
      if (!current) return;
      setProfile(loaded);
      setFailed(loaded === null);
    });
    return () => {
      current = false;
    };
  }, [userId, season, refresh, changes]);

  if (!profile) {
    return failed ? (
      <p className="error" role="alert">
        {t('books.profileError')}
      </p>
    ) : (
      <Skeleton>
        <div className="card profile-rings">
          <Rings filled={[]} />
          <div className="season">
            <Bone shape="short" />
          </div>
        </div>
        <p className="section-title">{t('books.readingNow')}</p>
        <BoneList count={1} lead="cover-small" />
        <p className="section-title">{t('books.finishedBooks')}</p>
        <BoneList count={2} lead="cover-small" />
      </Skeleton>
    );
  }

  // FR-LIST-002: someone else's books carry a bookmark.
  const from = profile.user.you ? undefined : profile.user.id;
  const index = profile.seasons.indexOf(profile.season);
  const older = profile.seasons[index + 1];
  const newer = index > 0 ? profile.seasons[index - 1] : undefined;

  // The book and its ring show only once they have arrived.
  const current = profile.season === profile.seasons[0];
  const star = current && celebrate !== null ? profile.finished.find((b) => b.id === celebrate) : undefined;
  const come = party.id === celebrate ? party : { id: celebrate, ring: false, book: false, over: false };
  const awaited = star && !come.book ? star : null;
  const moment = star ? momentOf(profile, star) : 'full';
  const ringAwaited = star && !come.ring && moment !== 'full' ? star.ring : null;
  const rings = profile.rings.filter((r) => r !== ringAwaited);
  const count = RINGS.filter((r) => rings.includes(r)).length;
  const progress = (step: Partial<typeof party>) => setParty((p) => ({ ...(p.id === celebrate ? p : { ring: false, book: false, over: false }), id: celebrate, ...step }));

  // FR-PROF-003: the season in numbers: books finished, rings filled, the stars given on average.
  const rated = profile.finished.flatMap((b) => (b.rating === null ? [] : [b.rating]));
  const average = rated.length > 0 ? rated.reduce((sum, r) => sum + r, 0) / rated.length : null;

  return (
    <>
      <div className="card profile-rings">
        <dl className="stats">
          <div>
            <dt className="sub">{t('books.stats.finished')}</dt>
            <dd>{profile.finished.length - (awaited ? 1 : 0)}</dd>
          </div>
          <div>
            <dt className="sub">{t('books.stats.rings')}</dt>
            <dd>{t('books.stats.ringsValue', { count })}</dd>
          </div>
          <div>
            <dt className="sub">{t('books.stats.rating')}</dt>
            <dd>{average === null ? '–' : average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</dd>
          </div>
        </dl>
        <Rings filled={rings} pop={star && come.ring && !come.over ? star.ring : null} />
        <div className="season">
          {profile.seasons.length > 1 && (
            <button type="button" className="link" disabled={older === undefined} aria-label={t('books.olderSeason')} onClick={() => older !== undefined && setSeason(older)}>
              ‹
            </button>
          )}
          <p className="sub">{t('books.ringsFilled', { season: profile.season, count })}</p>
          {profile.seasons.length > 1 && (
            <button type="button" className="link" disabled={newer === undefined} aria-label={t('books.newerSeason')} onClick={() => newer !== undefined && setSeason(newer)}>
              ›
            </button>
          )}
        </div>
      </div>
      {profile.reading.length === 0 && whenNotReading ? (
        whenNotReading
      ) : (
        <>
          <p className="section-title">{t('books.readingNow')}</p>
          <CoverGrid books={profile.reading} onOpen={onOpen} from={from} />
        </>
      )}
      {upNext}
      <p className="section-title">{t('books.finishedBooks')}</p>
      <div className="profile-shelf">
        <CoverGrid books={profile.finished} onOpen={onOpen} awaited={awaited?.id} from={from} />
      </div>
      {/* FR-LIST-008: what someone else wants to read, to copy to one's own list. */}
      {profile.list && profile.list.length > 0 && (
        <>
          <p className="section-title">{t('books.list.theirs', { name: profile.user.displayName })}</p>
          <div className="list">
            {profile.list.map((book) => (
              <div key={book.id} className="result-row">
                <button type="button" className="row" onClick={() => openBook({ title: book.title, author: book.author, isbn: book.isbn, coverUrl: book.coverUrl })}>
                  <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
                  <span className="grow">
                    <b className="one">{book.title}</b>
                    {book.author && <span className="sub one">{book.author}</span>}
                  </span>
                </button>
                <Bookmark book={book} from={from} />
              </div>
            ))}
          </div>
        </>
      )}
      {star && !come.over && (
        <Celebration
          key={star.id}
          book={star}
          moment={moment}
          filled={profile.rings}
          onRing={() => progress({ ring: true })}
          onBook={() => progress({ book: true })}
          onEnd={() => progress({ ring: true, book: true, over: true })}
        />
      )}
    </>
  );
}

/** FR-PROF-003: the books as covers, with title and stars below; each opens the book. */
function CoverGrid({ books, onOpen, awaited, from }: { readonly from?: string | undefined; readonly books: readonly Book[]; readonly onOpen?: ((book: Book) => void) | undefined; readonly awaited?: string | undefined }) {
  const { t } = useI18n();
  if (books.length === 0) {
    return (
      <div className="list">
        <div className="row sub">{t('books.none')}</div>
      </div>
    );
  }
  return (
    <div className="cover-grid">
      {books.map((book) => {
        const inner = (
          <>
            <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} />
            <span className="cover-title one">{book.title}</span>
            {book.rating !== null && <StarLine rating={book.rating} />}
          </>
        );
        const className = `cover-item${book.id === awaited ? ' awaited' : ''}`;
        if (from !== undefined)
          return (
            <div key={book.id} className="cover-cell">
              <button type="button" className={className} onClick={() => onOpen?.(book)}>
                {inner}
              </button>
              <Bookmark book={book} from={from} />
            </div>
          );
        return onOpen ? (
          <button key={book.id} type="button" className={className} data-book={book.id} onClick={() => onOpen(book)}>
            {inner}
          </button>
        ) : (
          <div key={book.id} className={className}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
