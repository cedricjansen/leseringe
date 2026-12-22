import { countryNames } from '../../core/locale.ts';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Avatar } from '../../core/avatar.tsx';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import type { GroupWidgetsProps } from '../../core/module.ts';
import type { SeasonBook } from './journey.ts';
import { booklet, machine, PER_PAGE, spread, stampLines, stampsOf, type Stamp } from './passport.ts';
import { calm, useSeen } from './useSeen.ts';

/** How long the booklet lies closed before it opens by itself, and when the stamps come down after a turn (ms). */
const OPENS_AFTER = 1000;
const FIRST_STAMP = 700;
const STAMP_GAP = 320;
const SWIPE = 30;

/** FR-STATS-008: the group's passport, lying on the page: it opens by itself and is stamped page by page. */
export function Passport({ finished, season, groupName, members }: { readonly finished: readonly SeasonBook[]; readonly season: number } & Pick<GroupWidgetsProps, 'groupName' | 'members'>) {
  const { t, locale } = useI18n();
  const [box, seen] = useSeen<HTMLElement>(0.6);
  const book = useRef<HTMLDivElement>(null);
  const [turned, setTurned] = useState(0);
  // The furthest opening so far: pages beyond it have not been stamped yet.
  const [stamped, setStamped] = useState(0);
  const swipe = useRef<{ from: number | null; done: boolean }>({ from: null, done: false });

  const stamps = stampsOf(finished);
  const { pages, leaves } = booklet(stamps);
  const names = countryNames(locale);
  const nameOf = (code: string) => names.of(code) ?? code;
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso));

  const turnTo = (next: number) => {
    const to = Math.max(0, Math.min(leaves - 1, next));
    setTurned(to);
    setStamped((n) => Math.max(n, to));
  };
  useEffect(() => {
    if (!seen) return undefined;
    // Only if nobody has opened it already.
    const timer = setTimeout(
      () => {
        setTurned((n) => n || 1);
        setStamped((n) => n || 1);
      },
      calm() ? 0 : OPENS_AFTER,
    );
    return () => clearTimeout(timer);
  }, [seen]);

  // The booklet gives a little under each stamp.
  const count = spread(stamped).reduce((sum, page) => sum + (pages[page]?.length ?? 0), 0);
  useEffect(() => {
    if (count === 0 || calm()) return undefined;
    const timers = Array.from({ length: count }, (_, i) =>
      setTimeout(() => book.current?.animate([{ translate: '0 0' }, { translate: '0 3px' }, { translate: '0 0' }], 110), FIRST_STAMP + i * STAMP_GAP + 240),
    );
    return () => timers.forEach(clearTimeout);
  }, [stamped, count]);

  const tap = (step: number) => {
    // A swipe ends in a click as well: it has turned the page already.
    if (swipe.current.done) {
      swipe.current.done = false;
      return;
    }
    nudge();
    turnTo(turned + step);
  };

  const stampView = (stamp: Stamp, i: number, page: number) => {
    const name = nameOf(stamp.country);
    const lines = stampLines(name.toLocaleUpperCase(locale));
    const longest = Math.max(...lines.map((line) => line.length));
    const shape = i % 3;
    const order = i - page * PER_PAGE + (page % 2 === 0 && page > 0 ? (pages[page - 1]?.length ?? 0) : 0);
    const size = Math.min(12, ((shape ? 70 : 60) / longest) * 1.45);
    return (
      <svg
        key={stamp.country}
        className="stamp"
        viewBox="0 0 100 80"
        role="img"
        aria-label={`${name}, ${date(stamp.date)}`}
        style={{ '--ink': stamp.ring === 'africa' ? '#26262a' : `color-mix(in srgb, var(--ring-${stamp.ring}) 78%, black)`, '--tilt': `${String(((i * 47) % 19) - 9)}deg`, '--late': `${String(FIRST_STAMP + order * STAMP_GAP)}ms` } as CSSProperties}
      >
        <g fill="none" stroke="currentColor" strokeWidth="2.5">
          {shape === 0 && (
            <>
              <circle cx="50" cy="40" r="36" />
              <circle cx="50" cy="40" r="32" strokeWidth="1" />
            </>
          )}
          {shape === 1 && (
            <>
              <rect x="8" y="12" width="84" height="56" rx="7" />
              <rect x="12" y="16" width="76" height="48" rx="4" strokeWidth="1" />
            </>
          )}
          {shape === 2 && (
            <>
              <path d="M27 6h46l21 34-21 34H27L6 40z" />
              <path d="M29 10h42l18 30-18 30H29L11 40z" strokeWidth="1" />
            </>
          )}
        </g>
        <g fill="currentColor" textAnchor="middle" fontWeight="700">
          <text x="50" y={lines.length > 1 ? 26 : 30} fontSize="9">
            {stamp.country}
          </text>
          {lines.map((line, k) => (
            <text key={k} x="50" y={(lines.length > 1 ? 37 : 45) + k * (size + 1)} fontSize={size}>
              {line}
            </text>
          ))}
          <text x="50" y="60" fontSize="8.5">
            {date(stamp.date).toLocaleUpperCase(locale)}
          </text>
        </g>
      </svg>
    );
  };

  const paper = (page: number): ReactNode => (
    <>
      {pages[page] && <div className={`stamps${page <= spread(stamped)[1] ? ' down' : ''}`}>{pages[page].map((stamp, k) => stampView(stamp, page * PER_PAGE + k, page))}</div>}
      {page === pages.length && <p className="passport-room">{t('stats.passport.room')}</p>}
      <span className="passport-number" aria-hidden="true">
        {page + 1}
      </span>
    </>
  );
  const latest = stamps.at(-1);
  const about = (
    <>
      <div className="passport-holder">
        <div className="passport-photo" aria-hidden="true">
          {members.slice(0, 4).map((m) => (
            <Avatar key={m.id} user={m} />
          ))}
        </div>
        <dl>
          <dt>{t('stats.passport.group')}</dt>
          <dd className="one">{groupName}</dd>
          <dt>{t('stats.passport.season')}</dt>
          <dd>{season}</dd>
        </dl>
      </div>
      <dl>
        <dt>{t('stats.passport.countries')}</dt>
        <dd>{stamps.length}</dd>
        <dt>{t('stats.passport.latest')}</dt>
        <dd className="one">{latest ? `${nameOf(latest.country)}, ${date(latest.date)}` : '–'}</dd>
      </dl>
      <div className="passport-machine" aria-hidden="true">
        {`P<${machine(groupName)}`.padEnd(40, '<')}
        <br />
        {[String(season), ...stamps.map((stamp) => stamp.country)].join('<').padEnd(40, '<')}
      </div>
    </>
  );

  return (
    <section ref={box} className={`passport${seen ? ' play' : ''}`} aria-label={t('stats.passport')}>
      <div
        ref={book}
        className={`passport-book${turned === 0 ? ' closed' : ''}`}
        onPointerDown={(e) => (swipe.current = { from: e.clientX, done: false })}
        onPointerUp={(e) => {
          const { from } = swipe.current;
          if (from === null || Math.abs(e.clientX - from) < SWIPE) return;
          swipe.current = { from: null, done: true };
          turnTo(turned + (e.clientX < from ? 1 : -1));
        }}
      >
        {Array.from({ length: leaves }, (_, i) => (
          <div key={i} className={`leaf${i < turned ? ' over' : ''}`} style={{ zIndex: i < turned ? i + 1 : leaves - i + 20 }}>
            <div className={`leaf-face ${i === 0 ? 'passport-cover' : 'paper'}`} inert={i !== turned}>
              {i === 0 ? (
                <>
                  <strong>{groupName}</strong>
                  <svg viewBox="0 0 100 70" width="84" fill="none" stroke="currentColor" strokeWidth="3.2" aria-hidden="true">
                    {[
                      [24, 22],
                      [50, 22],
                      [76, 22],
                      [37, 35],
                      [63, 35],
                    ].map(([x, y]) => (
                      <circle key={x} cx={x} cy={y} r="13" />
                    ))}
                    <path d="M14 58q18-8 36 2 18-10 36-2" strokeLinecap="round" />
                  </svg>
                  <em>{t('stats.passport')}</em>
                </>
              ) : (
                paper(i * 2 - 2)
              )}
            </div>
            <div className={`leaf-face verso paper${i === 0 ? ' passport-about' : ''}`} inert={i !== turned - 1}>
              {i === 0 ? about : paper(i * 2 - 1)}
            </div>
          </div>
        ))}
        <button type="button" className="passport-turn verso" aria-label={t('stats.passport.back')} disabled={turned === 0} onClick={() => tap(-1)} />
        <button type="button" className="passport-turn" aria-label={t('stats.passport.next')} disabled={turned >= leaves - 1} onClick={() => tap(1)} />
      </div>
      <p className="sub">{t('stats.passport.hint')}</p>
    </section>
  );
}
