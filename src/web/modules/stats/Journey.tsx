import { countryNames } from '../../core/locale.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../../core/avatar.tsx';
import { useI18n } from '../../core/i18n.ts';
import type { GroupWidgetsProps } from '../../core/module.ts';
import { openBook } from '../../core/navigate.ts';
import { useSession } from '../../core/session.ts';
import { distance, journeyOf, stopOf, type SeasonBook } from './journey.ts';
import { shortestOrder, wayLength } from './shortest.ts';
import { calm, useSeen } from './useSeen.ts';
import { MAP_HEIGHT, MAP_WIDTH, onMap, onSheet, shortestWay, wayPath } from './world.ts';
import { WorldDots } from './WorldDots.tsx';

const WHOLE_GROUP = 'group';
/** A long journey is drawn faster, so that none takes much longer than this (ms). */
const LONGEST = 9000;

/** FR-STATS-003: the journey of one member, or of the whole group together, through the books they finished, on a schematic world map. */
export function JourneyWidget({ finished, members }: { readonly finished: readonly SeasonBook[]; readonly members: GroupWidgetsProps['members'] }) {
  const { t } = useI18n();
  const { user: me } = useSession();
  const [chosen, setChosen] = useState(me.id);
  const together = chosen === WHOLE_GROUP;
  const person = together ? null : (members.find((m) => m.id === chosen) ?? members[0] ?? null);
  const [box, seen] = useSeen<HTMLElement>(0.35, 1800);
  const [shortest, setShortest] = useState(false);
  const asRead = useMemo(() => journeyOf(finished, person?.id ?? null), [finished, person]);
  // FR-STATS-015: the same books in the shortest order.
  const best = useMemo(() => shortestOrder(asRead.map(stopOf)).flatMap((i) => asRead[i] ?? []), [asRead]);
  const stops = shortest ? best : asRead;
  const saves = Math.round(wayLength(asRead.map(stopOf))) - Math.round(wayLength(best.map(stopOf)));
  return (
    <section ref={box} className="card widget" aria-label={t('stats.journey')}>
      <div className="journey-head">
        <h2 className="widget-title">{t('stats.journey')}</h2>
        <label className="journey-person">
          {person && <Avatar user={person} />}
          <span className="one" aria-hidden="true">
            {person?.displayName ?? t('stats.journey.group')}
          </span>
          <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 4.5l3 3 3-3" />
          </svg>
          <select aria-label={t('stats.journey.whose')} value={person?.id ?? WHOLE_GROUP} onChange={(e) => setChosen(e.target.value)}>
            <option value={WHOLE_GROUP}>{t('stats.journey.group')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        </label>
      </div>
      <JourneyMap key={`${person?.id ?? WHOLE_GROUP}:${String(shortest)}:${stops.map((s) => s.book.id).join()}`} stops={stops} asRead={shortest ? asRead : null} seen={seen} names={together} saves={saves} onWay={() => setShortest(!shortest)} />
    </section>
  );
}

/** The map draws the way from pin to pin once it is seen; a new person starts it afresh (by its key). */
function JourneyMap({ stops, asRead, seen, names, saves, onWay }: { readonly stops: readonly SeasonBook[]; /** The order as read, when the shortest one is shown. */ readonly asRead: readonly SeasonBook[] | null; readonly seen: boolean; /** Say who read each book. */ readonly names: boolean; /** By how many kilometres the shortest way is shorter. */ readonly saves: number; /** Changes between the way as read and the shortest one. */ readonly onWay: () => void }) {
  const { t, locale } = useI18n();
  // How many stops have been reached, and the one the line below names.
  const [reached, setReached] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const route = useRef<SVGPathElement>(null);
  const plane = useRef<SVGPathElement>(null);
  const counter = useRef<HTMLSpanElement>(null);
  const places = useMemo(() => stops.map(stopOf), [stops]);
  const total = wayLength(places);
  const read = asRead?.map(stopOf) ?? null;
  const format = new Intl.NumberFormat(locale);

  useEffect(() => {
    if (!seen || places.length === 0) return undefined;
    const legs = places.slice(1).map((to, i) => shortestWay(places[i] ?? to, to));
    // FR-STATS-015: the kilometres behind the plane.
    const lengths = places.slice(1).map((to, i) => distance(places[i] ?? to, to));
    const digits = new Intl.NumberFormat(locale);
    const count = (kilometres: number) => {
      if (counter.current) counter.current.textContent = digits.format(Math.round(kilometres));
    };
    const time = (way: readonly unknown[]) => 350 + way.length * 13;
    const pace = Math.min(1, LONGEST / legs.reduce((sum, way) => sum + time(way) + 220, 1));
    let leg = 0;
    let started: number | null = null;
    let first = true;
    let frame = requestAnimationFrame(function draw(now) {
      if (calm() || legs.length === 0) {
        route.current?.setAttribute('d', wayPath(legs.flat()));
        count(wayLength(places));
        setReached(places.length);
        return;
      }
      if (first) {
        first = false;
        setReached(1);
        started = now + 350;
      }
      started ??= now;
      const way = legs[leg] ?? [];
      const share = Math.max(0, Math.min(1, (now - started) / (time(way) * pace)));
      const eased = share < 0.5 ? 2 * share * share : 1 - 2 * (1 - share) ** 2;
      count(lengths.slice(0, leg).reduce((sum, length) => sum + length, 0) + eased * (lengths[leg] ?? 0));
      const part = way.slice(0, Math.max(1, Math.round(eased * (way.length - 1)) + 1));
      route.current?.setAttribute('d', wayPath([...legs.slice(0, leg).flat(), ...part]));
      const at = part.at(-1);
      const before = part.at(-2) ?? at;
      const after = part.length < 2 ? (way[1] ?? at) : at;
      if (at && before && after) {
        const [x, y] = onMap(at);
        const [x0, y0] = onMap(before);
        const [x1, y1] = onMap(after);
        if (Math.abs(x1 - x0) < MAP_WIDTH / 2) {
          plane.current?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI).toFixed(1)})`);
          plane.current?.setAttribute('visibility', onSheet(at) ? 'visible' : 'hidden');
        }
      }
      if (share >= 1) {
        leg += 1;
        setReached(leg + 1);
        started = now + 220 * pace;
      }
      if (leg < legs.length) frame = requestAnimationFrame(draw);
      else plane.current?.setAttribute('visibility', 'hidden');
    });
    return () => cancelAnimationFrame(frame);
  }, [seen, places, locale]);

  const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso)) : '');
  const countries = countryNames(locale);
  const where = ({ book }: SeasonBook) => (book.country ? (countries.of(book.country) ?? book.country) : t('stats.journey.noCountry', { ring: t(`books.ring.${book.ring}`) }));

  const reader = (entry: SeasonBook) => (names ? `${entry.user.displayName} · ` : '');

  // Books in one place share a pin.
  const pins = new Map<string, { readonly at: readonly [number, number]; readonly stops: number[] }>();
  places.slice(0, reached).forEach((place, i) => {
    const key = place.join();
    const pin = pins.get(key) ?? { at: onMap(place), stops: [] };
    pin.stops.push(i);
    pins.set(key, pin);
  });
  const shown = Math.min(picked ?? reached - 1, stops.length - 1);
  const stop = stops[shown];
  const next = (step: number) => setPicked(Math.max(0, Math.min(stops.length - 1, shown + step)));

  return (
    <>
      {/* The pins are for the finger; the list below says the same to screen readers, the arrows reach every stop. */}
      <div className="journey-map" aria-hidden="true">
        {/* A picture of its own: the way moves above it, and its thousands of dots are drawn only once. */}
        <svg className="world" viewBox={`0 0 ${String(MAP_WIDTH)} ${String(MAP_HEIGHT)}`}>
          <WorldDots />
        </svg>
        <svg className="world journey-way" viewBox={`0 0 ${String(MAP_WIDTH)} ${String(MAP_HEIGHT)}`}>
        {read && <path className="journey-route-read" d={wayPath(read.slice(1).flatMap((to, i) => shortestWay(read[i] ?? to, to)))} />}
        <path ref={route} className="journey-route" />
        {[...pins].map(([key, pin]) => {
          const last = pin.stops.at(-1) ?? 0;
          const ring = stops[last]?.book.ring ?? 'europe';
          return (
            <g
              key={`${key}:${String(pin.stops.length)}`}
              className={`journey-pin${pin.stops.includes(shown) ? ' on' : ''}`}
              transform={`translate(${String(pin.at[0])} ${String(pin.at[1])})`}
              // Again and again: the books of this place in turn.
              onClick={() => setPicked(pin.stops[(pin.stops.indexOf(shown) + 1) % pin.stops.length] ?? last)}
            >
              <circle r="16" cy="-6" fill="transparent" />
              <g className="journey-pin-body">
                <path d="M0 0C-3 -5 -6.5 -7.5 -6.5 -11.5A6.5 6.5 0 0 1 6.5 -11.5C6.5 -7.5 3 -5 0 0Z" fill={`var(--ring-${ring})`} stroke="var(--card)" strokeWidth="1.2" />
                {pin.stops.length > 1 ? (
                  <text y="-8.5" textAnchor="middle" className={`on-${ring}`}>
                    {pin.stops.length}
                  </text>
                ) : (
                  <circle cy="-11.5" r="2.2" fill="var(--card)" />
                )}
              </g>
            </g>
          );
        })}
        <path ref={plane} visibility="hidden" d="M7 0L-5 -5L-2.5 0L-5 5Z" fill="var(--tint)" stroke="var(--card)" strokeWidth="1" />
        </svg>
      </div>
      {total > 0 && (
        <div className="journey-km">
          <p>
            <span className="visually-hidden">{t('stats.journey.km', { km: format.format(Math.round(total)) })}</span>
            <span aria-hidden="true">
              <b ref={counter}>{format.format(0)}</b> km
            </span>
            {(read || saves <= 0) && <span className="sub">{t(saves > 0 ? 'stats.journey.shortest' : 'stats.km.shortest')}</span>}
          </p>
          {saves > 0 && (
            <button type="button" className="journey-save" onClick={onWay}>
              {t(read ? 'stats.journey.asRead' : 'stats.journey.save', { km: format.format(saves) })}
            </button>
          )}
        </div>
      )}
      <ol className="visually-hidden">
        {stops.map((entry) => (
          <li key={entry.book.id}>{`${reader(entry)}${entry.book.title}, ${where(entry)}, ${date(entry.book.finishedAt)}`}</li>
        ))}
      </ol>
      <div className="journey-stop">
        {stops.length === 0 && <p className="sub">{t('stats.journey.empty')}</p>}
        {stop && (
          <>
            <button type="button" className="journey-step" aria-label={t('stats.journey.before')} disabled={shown <= 0} onClick={() => next(-1)}>
              ‹
            </button>
            <button type="button" className="journey-book" onClick={() => openBook({ bookId: stop.book.id })}>
              <i style={{ background: `var(--ring-${stop.book.ring})` }} aria-hidden="true" />
              <span>
                <b className="one">{stop.book.title}</b>
                <span className="sub one">{reader(stop)}{t('stats.journey.stop', { number: shown + 1, count: stops.length, place: where(stop), date: date(stop.book.finishedAt) })}</span>
              </span>
            </button>
            <button type="button" className="journey-step" aria-label={t('stats.journey.after')} disabled={shown >= stops.length - 1} onClick={() => next(1)}>
              ›
            </button>
          </>
        )}
      </div>
    </>
  );
}
