import { useId, useRef, useState } from 'react';
import { PersonPhoto } from '../../core/PersonPage.tsx';
import { useI18n } from '../../core/i18n.ts';
import { openBook } from '../../core/navigate.ts';
import { BookCover, Bookmark } from '../books/index.ts';
import type { MapPin } from './pins.ts';
import { personCards, sheetPlace } from './sheet.ts';

/** FR-MAP-007: the most books a card shows before "+N more". */
const MAX_BOOKS = 4;

/**
 * FR-MAP-007: the glass sheet for a cluster or a pin: a title (place, number of books) with a
 * close button, one compact card per person swiped sideways, dots below. A book opens its page.
 */
export function ClusterSheet({
  pins,
  me,
  countryName,
  onClose,
  onMove,
}: {
  readonly pins: readonly MapPin[];
  readonly me: string;
  readonly countryName: (code: string) => string;
  readonly onClose: () => void;
  readonly onMove: (pin: MapPin) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const cards = personCards(pins);
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  // Cards opened to all their books ("+N more").
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (user: string) =>
    setOpened((now) => {
      const next = new Set(now);
      if (!next.delete(user)) next.add(user);
      return next;
    });
  const place = sheetPlace(pins);
  const where = place === null ? null : 'country' in place ? countryName(place.country) : t(`books.ring.${place.ring}`);
  const count = pins.length;
  const title =
    where === null ? t(count === 1 ? 'map.oneBookHere' : 'map.cluster', { count }) : t(count === 1 ? 'map.sheetTitleOne' : 'map.sheetTitle', { place: where, count });
  // FR-MAP-006: one's own pin is moved from its own sheet.
  const movable = count === 1 && pins[0]?.user.id === me && pins[0].book.country ? pins[0] : null;

  /** The card nearest the left edge is the one shown. */
  const follow = () => {
    const element = track.current;
    if (!element) return;
    const left = element.scrollLeft;
    let nearest = 0;
    Array.from(element.children).forEach((child, index) => {
      const offset = (child as HTMLElement).offsetLeft - element.offsetLeft;
      const best = (element.children[nearest] as HTMLElement).offsetLeft - element.offsetLeft;
      if (Math.abs(offset - left) < Math.abs(best - left)) nearest = index;
    });
    setCurrent(nearest);
  };

  const goTo = (index: number) => {
    const element = track.current;
    const card = element?.children[index] as HTMLElement | undefined;
    if (!element || !card) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollTo({ left: card.offsetLeft - element.offsetLeft, behavior: still ? 'auto' : 'smooth' });
    setCurrent(index);
  };

  return (
    <section className="map-sheet glass" aria-labelledby={titleId}>
      <header className="map-sheet-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="map-sheet-close" aria-label={t('map.close')} onClick={onClose}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div ref={track} className={`map-cards${cards.length === 1 ? ' single' : ''}`} onScroll={follow}>
        {cards.map((card) => {
          const open = opened.has(card.user.id);
          // Two lines of two at most: past four books, the three newest and "+N more".
          const books = open || card.books.length <= MAX_BOOKS ? card.books : card.books.slice(0, MAX_BOOKS - 1);
          const hidden = card.books.length - books.length;
          return (
          <article key={card.user.id} className="map-card" aria-label={card.user.displayName}>
            <div className="map-card-who">
              <PersonPhoto user={card.user} />
              <b className="one">{card.user.displayName}</b>
              <span className="sub one">
                {[card.finished > 0 && t('map.countFinished', { count: card.finished }), card.reading > 0 && t('map.countReading', { count: card.reading })]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {movable && card.user.id === me && (
                <button type="button" className="link small" onClick={() => onMove(movable)}>
                  {t('map.move')}
                </button>
              )}
            </div>
            <ul className="map-card-books">
              {books.map(({ book }) => (
                <li key={book.id}>
                  <button
                    type="button"
                    className={book.status === 'finished' ? 'done' : undefined}
                    aria-label={t('map.bookPage', { title: book.title })}
                    onClick={() => openBook({ bookId: book.id })}
                  >
                    <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
                    <span className="map-card-title">{book.title}</span>
                  </button>
                  {card.user.id !== me && <Bookmark book={book} from={card.user.id} />}
                </li>
              ))}
              {card.books.length > MAX_BOOKS && (
                <li>
                  <button type="button" className="map-card-more" aria-expanded={open} onClick={() => toggle(card.user.id)}>
                    {open ? t('map.fewer') : t('map.more', { count: hidden })}
                  </button>
                </li>
              )}
            </ul>
          </article>
          );
        })}
      </div>
      {cards.length > 1 && (
        <div className="map-dots">
          {cards.map((card, index) => (
            <button
              key={card.user.id}
              type="button"
              className={index === current ? 'on' : undefined}
              aria-label={t('map.showPerson', { name: card.user.displayName, index: index + 1, count: cards.length })}
              aria-current={index === current ? 'true' : undefined}
              onClick={() => goTo(index)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
