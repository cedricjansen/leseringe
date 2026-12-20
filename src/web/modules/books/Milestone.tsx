import { Avatar } from '../../core/avatar.tsx';
import { useI18n } from '../../core/i18n.ts';
import { openBook } from '../../core/navigate.ts';
import { EntryActions } from './Comments.tsx';
import type { Person } from './mentions.ts';
import type { Reaction } from './Reactions.tsx';
import type { Book } from './types.ts';

/** The five rings as on the logo, for the "all five" medal. */
const FIVE = [
  [45, 45],
  [125, 45],
  [205, 45],
  [85, 75],
  [165, 75],
] as const;

/**
 * FR-BOARD-008: a milestone as an achievement across the whole width of Activity, in the ring's
 * colour (all five colours for all five rings): a medal that pops in, a shine that sweeps over
 * it once, and reactions and comments like any entry.
 */
export function MilestoneCard({
  kind,
  user,
  book,
  at,
  reactions,
  comments,
  onPerson,
}: {
  readonly kind: 'ring' | 'rings';
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: Book;
  readonly at: string;
  readonly reactions: readonly Reaction[];
  readonly comments: number;
  readonly onPerson?: ((person: Person) => void) | undefined;
}) {
  const { t, language } = useI18n();
  const ring = t(`books.ring.${book.ring}`);
  const season = String(book.season ?? new Date(at).getFullYear());
  const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(new Date(at));
  const title = kind === 'rings' ? t('books.milestone.rings', { name: user.displayName }) : t('books.milestone.ring', { name: user.displayName, ring });
  return (
    <article className={`milestone ${kind === 'rings' ? 'all-rings' : `ev-${book.ring}`}`} aria-label={title}>
      <span className="shine" aria-hidden="true" />
      <div className="milestone-top">
        <span className="medal" aria-hidden="true">
          {kind === 'rings' ? (
            <svg viewBox="0 0 250 118">
              {FIVE.map(([x, y]) => (
                <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="34" />
              ))}
            </svg>
          ) : (
            <svg viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="34" />
            </svg>
          )}
        </span>
        <div className="grow">
          <p className="milestone-label">
            {t('books.milestone.badge')} · {day}
          </p>
          <h3>{title}</h3>
          <p className="milestone-sub">
            <Avatar user={user} />
            <button type="button" className="book-link" onClick={() => openBook({ bookId: book.id })}>
              {kind === 'rings' ? t('books.milestone.ringsSub', { season, title: book.title }) : t('books.milestone.ringSub', { ring, season, title: book.title })}
            </button>
          </p>
        </div>
      </div>
      <EntryActions bookId={book.id} kind={kind} reactions={reactions} comments={comments} {...(onPerson ? { onPerson } : {})} />
    </article>
  );
}
