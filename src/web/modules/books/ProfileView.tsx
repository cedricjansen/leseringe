import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { BookCover } from './BookCover.tsx';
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
  pop = null,
  onOpen,
  onLoaded,
  whenNotReading,
}: {
  readonly userId: string;
  readonly pop?: string | null;
  readonly onOpen?: (book: Book) => void;
  readonly onLoaded?: (profile: Profile) => void;
  /** FR-STATUS-003: shown in place of "Reading now" while nothing is being read. */
  readonly whenNotReading?: ReactNode;
}) {
  const { t } = useI18n();
  const [season, setSeason] = useState<number | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  // The latest callback, without asking for the profile again when it changes.
  const loadedCallback = useRef(onLoaded);
  useEffect(() => {
    loadedCallback.current = onLoaded;
  });

  useEffect(() => {
    let current = true;
    void loadProfile(userId, season).then((loaded) => {
      if (!current) return;
      setProfile(loaded);
      setFailed(loaded === null);
      if (loaded) loadedCallback.current?.(loaded);
    });
    return () => {
      current = false;
    };
  }, [userId, season]);

  if (!profile) {
    return failed ? (
      <p className="error" role="alert">
        {t('books.profileError')}
      </p>
    ) : (
      <Skeleton>
        <div className="card profile-rings">
          <Rings filled={[]} pop={null} />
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

  const index = profile.seasons.indexOf(profile.season);
  const older = profile.seasons[index + 1];
  const newer = index > 0 ? profile.seasons[index - 1] : undefined;
  const count = RINGS.filter((r) => profile.rings.includes(r)).length;

  return (
    <>
      <div className="card profile-rings">
        <Rings filled={profile.rings} pop={profile.season === profile.seasons[0] ? pop : null} />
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
          <BookList books={profile.reading} onOpen={onOpen} />
        </>
      )}
      <p className="section-title">{t('books.finishedBooks')}</p>
      <BookList books={profile.finished} onOpen={onOpen} />
    </>
  );
}

function BookList({ books, onOpen }: { readonly books: readonly Book[]; readonly onOpen?: ((book: Book) => void) | undefined }) {
  const { t } = useI18n();
  if (books.length === 0) {
    return (
      <div className="list">
        <div className="row sub">{t('books.none')}</div>
      </div>
    );
  }
  return (
    <div className="list">
      {books.map((book) =>
        onOpen ? (
          <button key={book.id} type="button" className="row" onClick={() => onOpen(book)}>
            <BookLine book={book} />
            <span className="chevron-right sub" aria-hidden="true">
              ›
            </span>
          </button>
        ) : (
          <div key={book.id} className="row">
            <BookLine book={book} />
          </div>
        ),
      )}
    </div>
  );
}

/** FR-BOOK-001, FR-BOOK-006: cover, title, author, ring, stars and review. */
export function BookLine({ book }: { readonly book: Book }) {
  const { t } = useI18n();
  return (
    <>
      <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
      <span className="grow">
        <b className="one">{book.title}</b>
        <span className="sub">
          {[book.author, t(`books.ring.${book.ring}`)].filter(Boolean).join(' · ')}
          {book.rating !== null && (
            <>
              {' · '}
              <StarLine rating={book.rating} />
            </>
          )}
        </span>
        {book.review && <span className="sub review">“{book.review}”</span>}
      </span>
    </>
  );
}
