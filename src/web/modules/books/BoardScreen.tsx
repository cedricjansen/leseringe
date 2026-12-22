import { RingsFooter } from '../../core/RingsFooter.tsx';
import { TimelineEnd } from './TimelineEnd.tsx';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../core/api.ts';
import { ALL_GROUPS } from '../../core/groupChoice.ts';
import { useI18n } from '../../core/i18n.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { useGroupSwitcher, usePersonViews, useSession } from '../../core/session.ts';
import { useRefresh } from '../../core/refresh.ts';
import { firstNew, openActivity } from './seen.ts';
import { Bone, Skeleton } from '../../core/Skeleton.tsx';
import { Avatar } from '../../core/avatar.tsx';
import { BookCover } from './BookCover.tsx';
import { Bookmark } from './Bookmark.tsx';
import { onBooksChanged } from './data.ts';
import { EntryActions } from './Comments.tsx';
import { MilestoneCard } from './Milestone.tsx';
import { bundled } from './bundle.ts';
import type { Person } from './mentions.ts';
import { HeartPop, type Reaction } from './Reactions.tsx';
import { useDoubleTap } from './doubleTap.ts';
import { StarLine } from './Rings.tsx';
import { goToTab, openBook } from '../../core/navigate.ts';
import type { Book } from './types.ts';

/** FR-BOARD-003: an entry: a book started or finished. */
export interface BoardEvent {
  readonly id: string;
  /** FR-BOARD-008: milestones too, named by the book that caused them. */
  readonly kind: 'started' | 'finished' | 'ring' | 'rings';
  /** FR-BOARD-008: a milestone's ring count: 1, 3 or 5. */
  readonly place?: number;
  readonly at: string;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly book: Book;
  /** FR-BOARD-002: the used reactions, counting only people sharing a group with the viewer. */
  readonly reactions: readonly Reaction[];
  /** FR-COMMENT-007: comments the viewer may see. */
  readonly comments: number;
}

/** FR-BOARD-003: entries grouped by month, in the reader's language. */
export function byMonth(events: readonly BoardEvent[], locale: string): { month: string; events: BoardEvent[] }[] {
  const format = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const months: { month: string; events: BoardEvent[] }[] = [];
  for (const event of events) {
    const month = format.format(new Date(event.at));
    const last = months.at(-1);
    if (last?.month === month) last.events.push(event);
    else months.push({ month, events: [event] });
  }
  return months;
}

/** FR-BOARD-010: the Activity filters, in the order of their chips. */
export const FILTERS = ['all', 'finished', 'started', 'mentions'] as const;
export type Filter = (typeof FILTERS)[number];

/** FR-BOARD-010: the chosen filter, kept while switching tabs (until the app starts again). */
let chosenFilter: Filter = 'all';

/**
 * The Activity tab (FR-BOARD-001, FR-BOARD-003, FR-GROUP-004): what people in the chosen
 * group, or all groups, started and finished, newest first. Older entries load on scroll.
 */
export function BoardScreen() {
  const { t, locale } = useI18n();
  const groups = useGroupSwitcher();
  const [group, setGroup] = useState<string | null>(groups ? null : ALL_GROUPS);
  const [filter, setFilter] = useState<Filter>(chosenFilter);
  const [events, setEvents] = useState<readonly BoardEvent[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const asked = useRef(0);

  useEffect(() => onBooksChanged(() => setChanges((n) => n + 1)), []);

  // FR-BOARD-007: opening Activity (and pulling it fresh) marks it seen; the visit's start says
  // where "New since your last visit" goes.
  const { user } = useSession();
  const refresh = useRefresh();
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void openActivity().then((before) => live && setSince(before));
    return () => {
      live = false;
    };
  }, [refresh]);

  const page = useCallback(
    (after: string | null) =>
      api<{ events: BoardEvent[]; next: string | null }>(
        'GET',
        `books/board?group=${encodeURIComponent(group ?? ALL_GROUPS)}&show=${filter}${after ? `&after=${encodeURIComponent(after)}` : ''}`,
      ),
    [group, filter],
  );

  // FR-BOARD-001: the newest entries on opening, after a change of group and after one's own changes.
  useEffect(() => {
    if (group === null) return undefined;
    const ask = ++asked.current;
    void page(null)
      .then((result) => {
        if (ask !== asked.current) return;
        setFailed(!result.ok);
        if (!result.ok) return;
        setEvents(result.data.events);
        setNext(result.data.next);
      })
      .catch(() => ask === asked.current && setFailed(true));
    return undefined;
  }, [group, page, changes]);

  const more = useCallback(() => {
    if (!next || loadingMore) return;
    const ask = asked.current;
    setLoadingMore(true);
    void page(next)
      .then((result) => {
        if (ask !== asked.current || !result.ok) return;
        setEvents((current) => [...(current ?? []), ...result.data.events]);
        setNext(result.data.next);
      })
      .finally(() => setLoadingMore(false));
  }, [next, loadingMore, page]);

  // Older entries as the end comes into view.
  useEffect(() => {
    const target = end.current;
    if (!target || !next) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) more();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [next, more]);

  const changeGroup = useCallback((value: string) => {
    setGroup((current) => {
      if (current !== value) setEvents(null);
      return value;
    });
  }, []);

  // FR-BOARD-010: a filter combines with the group; the list loads afresh.
  const changeFilter = useCallback((value: Filter) => {
    chosenFilter = value;
    setFilter((current) => {
      if (current !== value) setEvents(null);
      return value;
    });
  }, []);

  // FR-BOARD-009: which bundles are open, by their newest entry; they stay open as older entries load.
  const [opens, setOpens] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpens((current) => {
      const changed = new Set(current);
      if (!changed.delete(id)) changed.add(id);
      return changed;
    });

  // FR-COMMENT-008: a mentioned person's profile opens over Activity; Back returns to the same place.
  const views = usePersonViews();
  const [opened, setOpened] = useState<Person | null>(null);
  const [place, setPlace] = useState(0);
  const openPerson = (person: Person) => {
    setPlace(document.getElementById('main')?.scrollTop ?? 0);
    setOpened(person);
  };
  useLayoutEffect(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = opened ? 0 : place;
  }, [opened, place]);
  const onPerson = views ? openPerson : undefined;
  const newest = events ? firstNew(events, since, user.id) : null;

  return (
    <>
      {opened && views && (
        <div className="book-page">
          <NavBar back={{ label: t('tab.activity'), onClick: () => setOpened(null) }} title={opened.displayName} />
          <div className="person-head">
            <Avatar user={opened} size="large" />
          </div>
          <views.Profile userId={opened.id} />
        </div>
      )}
      <div hidden={opened !== null}>
      {groups && <groups.Switcher value={group} onChange={changeGroup} allowAll />}
      {/* FR-BOARD-010: filter chips under the group switcher. */}
      <div className="board-filters" role="group" aria-label={t('books.filter.label')}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => changeFilter(f)}>
            {t(`books.filter.${f}`)}
          </button>
        ))}
      </div>
      {failed && (
        <p className="error" role="alert">
          {t('books.boardError')}
        </p>
      )}
      {!failed && events === null && (
        <Skeleton className="tl">
          <section>
            <h2>
              <Bone shape="short" />
            </h2>
            <BoardEntryBones />
            <BoardEntryBones />
            <BoardEntryBones />
          </section>
        </Skeleton>
      )}
      {/* NFR-UX-004: the empty state says what to do next and offers it; FR-BOARD-010: one per filter. */}
      {events?.length === 0 && filter !== 'all' && (
        <div className="empty-state">
          <p className="sub">{t(`books.filter.empty.${filter}`)}</p>
          <button type="button" className="nav-action glass" onClick={() => changeFilter('all')}>
            {t('books.filter.showAll')}
          </button>
        </div>
      )}
      {events?.length === 0 && filter === 'all' && (
        <div className="empty-state">
          <p className="sub">{t('books.boardEmpty')}</p>
          <button type="button" className="nav-action glass" onClick={() => goToTab('add')}>
            {t('books.startBook')}
          </button>
        </div>
      )}
      {events && events.length > 0 && (
        <div className="tl">
          {byMonth(events, locale).map(({ month, events: inMonth }) => (
            <section key={month} aria-label={month}>
              <h2>{month}</h2>
              {bundled(inMonth, newest).map((item) => {
                const id = 'event' in item ? item.event.id : item.id;
                return (
                  <Fragment key={id}>
                    {id === newest && (
                      <p className="new-divider" role="separator" aria-label={t('books.newSince')}>
                        {t('books.newSince')}
                      </p>
                    )}
                    {'event' in item ? (
                      <BoardEntry event={item.event} onPerson={onPerson} />
                    ) : (
                      <Bundle kind={item.kind} events={item.events} open={opens.has(id)} onToggle={() => toggle(id)} onPerson={onPerson} />
                    )}
                  </Fragment>
                );
              })}
            </section>
          ))}
          <div ref={end} className="tl-end">
            {loadingMore && (
              <Skeleton>
                <BoardEntryBones />
              </Skeleton>
            )}
          </div>
        </div>
      )}
      {/* FR-BOARD-012: after the oldest entry. An empty list ends as other pages do (NFR-UI-016). */}
      {events && events.length > 0 && !next && <TimelineEnd key={`${group ?? ''}:${filter}`} />}
      {events?.length === 0 && <RingsFooter />}
      </div>
    </>
  );
}

/** NFR-UX-003: the shape of one board entry, while entries load. */
function BoardEntryBones() {
  return (
    <div className="ev">
      <div className="who">
        <Bone shape="avatar" />
        <Bone shape="short" />
      </div>
      <div className="card ev-card">
        <Bone shape="avatar" />
        <div className="grow bone-lines">
          <Bone shape="line" />
          <Bone shape="title" />
          <Bone shape="short" />
        </div>
        <Bone shape="cover-small" />
      </div>
    </div>
  );
}

/** FR-BOARD-009: a bundle: who, how many, the covers in a row; tapping shows the single entries. */
function Bundle({ kind, events, open, onToggle, onPerson }: { kind: 'started' | 'finished'; events: readonly BoardEvent[]; open: boolean; onToggle: () => void; onPerson: ((person: Person) => void) | undefined }) {
  const { t, locale } = useI18n();
  const [newest] = events;
  if (!newest) return null;
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const what = t(kind === 'finished' ? 'books.board.bundleFinished' : 'books.board.bundleStarted', { count: String(events.length) });
  const items = `bundle-${newest.id}`;
  return (
    <>
      <article className={`ev ev-bundle ${kind === 'finished' ? 'f' : 's'}`} aria-label={`${newest.user.displayName} ${what}`}>
        <div className="who">
          <Avatar user={newest.user} />
          <span className="grow">
            <b>{newest.user.displayName}</b> {what}
          </span>
          <time className="sub" dateTime={newest.at}>
            {day.format(new Date(newest.at))}
          </time>
        </div>
        <button type="button" className="card bundle-covers" aria-expanded={open} aria-controls={items} onClick={onToggle}>
          <span className="covers" aria-hidden="true">
            {events.map((event) => (
              <BookCover key={event.id} title={event.book.title} ring={event.book.ring} coverUrl={event.book.coverUrl} small />
            ))}
          </span>
          <span className="sub">{t(open ? 'books.board.bundleHide' : 'books.board.bundleShow', { count: String(events.length) })}</span>
        </button>
      </article>
      {/* Reactions and comments stay with each single entry; they are never merged. */}
      <div id={items} className="bundle-items" hidden={!open}>
        {open && events.map((event) => <BoardEntry key={event.id} event={event} onPerson={onPerson} />)}
      </div>
    </>
  );
}

/** FR-BOARD-003: one entry: a start, a finish, or a milestone (FR-BOARD-008). */
function BoardEntry({ event, onPerson }: { event: BoardEvent; onPerson: ((person: Person) => void) | undefined }) {
  const { t, locale } = useI18n();
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const at = new Date(event.at);
  const { book } = event;
  // FR-BOARD-011: a double tap on the card or cover adds a ❤️; a single tap on the cover opens the book.
  const [hearts, setHearts] = useState(0);
  const tap = useDoubleTap(
    () => setHearts((n) => n + 1),
    () => openBook({ bookId: book.id }),
  );
  // FR-LIST-002: other people's books only.
  const { user: me } = useSession();
  const bookmark = event.user.id === me.id ? null : <Bookmark book={book} from={event.user.id} />;
  return event.kind === 'ring' || event.kind === 'rings' ? (
      <MilestoneCard kind={event.kind} place={event.place ?? 1} user={event.user} book={book} at={event.at} reactions={event.reactions} />
    ) : (
    <article className={`ev ev-${book.ring} ${event.kind === 'finished' ? 'f' : 's'}`}>
      {/* NFR-UI-011: the ring marker cuts into the person's photo, as before. */}
      <div className="who">
        <Avatar user={event.user} />
        <span className="grow">
          <b>{event.user.displayName}</b> {t(event.kind === 'finished' ? 'books.board.finishedBook' : 'books.board.startedReading')}
        </span>
        <time className="sub" dateTime={event.at} title={`${day.format(at)}, ${time.format(at)}`}>
          {day.format(at)}
        </time>
      </div>
      {event.kind === 'started' ? (
        // NFR-UI-011: a start is one slim line.
        <div className="ev-line double-tap" onClick={tap}>
          <HeartPop pops={hearts} />
          <button type="button" className="book-link" tabIndex={-1} aria-hidden="true" data-double-tap="">
            <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
          </button>
          <div className="grow">
            <button type="button" className="book-link" onClick={() => openBook({ bookId: book.id })}>
              <b>{book.title}</b>
            </button>
            {book.author && <div className="sub">{book.author}</div>}
            <EntryActions bookId={book.id} kind={event.kind} reactions={event.reactions} comments={event.comments} bookmark={bookmark} {...(onPerson ? { onPerson } : {})} />
          </div>
        </div>
      ) : (
        // NFR-UI-011: a finish is a neutral card; only its label carries the ring's colour.
        <div className="card ev-card double-tap" onClick={tap}>
          <HeartPop pops={hearts} />
          {/* FR-PAGE-001: cover and title open the book's page (the cover once no second tap follows). */}
          <button type="button" className="book-link" tabIndex={-1} aria-hidden="true" data-double-tap="">
            <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} />
          </button>
          <div className="grow">
            <span className="done">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7" />
              </svg>
              {t('books.board.done', { ring: t(`books.ring.${book.ring}`) })}
            </span>
            <div>
              <button type="button" className="book-link" onClick={() => openBook({ bookId: book.id })}>
                <b>{book.title}</b>
              </button>
            </div>
            {book.author && <div className="sub">{book.author}</div>}
            {book.rating !== null && (
              <div>
                <StarLine rating={book.rating} />
              </div>
            )}
            {book.review && <div className="review">“{book.review}”</div>}
            <div className="sub">{t('books.board.added', { date: day.format(new Date(book.startedAt)) })}</div>
            <EntryActions bookId={book.id} kind={event.kind} reactions={event.reactions} comments={event.comments} bookmark={bookmark} {...(onPerson ? { onPerson } : {})} />
          </div>
        </div>
      )}
    </article>
  );
}
