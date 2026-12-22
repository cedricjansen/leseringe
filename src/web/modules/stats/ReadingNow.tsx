import { PersonPhoto } from '../../core/PersonPage.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { openBook, openOnMap } from '../../core/navigate.ts';
import { BookCover, Bookmark } from '../books/index.ts';
import type { SeasonBook } from './journey.ts';

/** FR-STATS-010: what the members are reading now; the pin opens the map there. */
export function ReadingNow({ reading, hasMap }: { readonly reading: readonly SeasonBook[]; readonly hasMap: boolean }) {
  const { t } = useI18n();
  const { user: me } = useSession();
  return (
    <section className="card widget" aria-label={t('stats.reading')}>
      <h2 className="widget-title">{t('stats.reading')}</h2>
      {reading.length === 0 ? (
        <p className="sub">{t('stats.reading.empty')}</p>
      ) : (
        <ul className="now-reading">
          {reading.map(({ user, book }) => (
            <li key={book.id}>
              <span className="now-cover">
                <button type="button" className="now-open" aria-label={t('stats.reading.open', { title: book.title, name: user.displayName })} onClick={() => openBook({ bookId: book.id })}>
                  <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} large />
                </button>
                {hasMap && (
                  <button type="button" className="now-pin" aria-label={t('stats.reading.map', { title: book.title })} onClick={() => openOnMap(book.id)}>
                    <span>
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke={`var(--ring-${book.ring})`} strokeWidth="2.4" aria-hidden="true">
                        <path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z" />
                        <circle cx="12" cy="9.500" r="2.300" />
                      </svg>
                    </span>
                  </button>
                )}
              </span>
              <span className="now-who">
                <PersonPhoto user={user}>
                  <span className="one">{user.displayName}</span>
                </PersonPhoto>
                {user.id !== me.id && <Bookmark book={book} from={user.id} />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
