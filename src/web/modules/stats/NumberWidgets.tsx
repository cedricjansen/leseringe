import { useEffect, useMemo, useRef } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { AROUND_EARTH, flightTime, flown, groupKilometres, pagesRead, type SeasonBook } from './journey.ts';
import { savedKilometres } from './shortest.ts';
import { calm, useSeen } from './useSeen.ts';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** A number whose digits roll into place, like a mileage counter; screen readers hear it whole. */
function Odometer({ value, rolling }: { readonly value: number; readonly rolling: boolean }) {
  const { locale } = useI18n();
  const text = new Intl.NumberFormat(locale).format(value);
  return (
    <span className="odometer" role="img" aria-label={text}>
      {Array.from(text).map((sign, i) =>
        /\d/.test(sign) ? (
          <span key={i} className="odometer-digit" aria-hidden="true">
            <span className="odometer-roll" style={{ transform: `translateY(${String(rolling ? Number(sign) * -10 : 0)}%)` }}>
              {DIGITS.map((digit) => (
                <span key={digit}>{digit}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={i} aria-hidden="true">
            {sign}
          </span>
        ),
      )}
    </span>
  );
}

/** FR-STATS-002: the pages the group has read together, as far as they are known. */
export function PagesWidget({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const { t } = useI18n();
  const [box, seen] = useSeen<HTMLElement>();
  const { pages, known, books } = pagesRead(finished);
  return (
    <section ref={box} className={`card widget widget-pages${seen ? ' play' : ''}`} aria-label={t('stats.pages')}>
      <div className="open-book" aria-hidden="true">
        <span className="leaf-left" />
        <span className="leaf-right" />
        {[0, 1, 2, 3].map((leaf) => (
          <span key={leaf} className="leaf-turning" style={{ animationDelay: `${String(100 + leaf * 300)}ms` }} />
        ))}
      </div>
      <div>
        <p className="widget-number">
          <Odometer value={pages} rolling={seen} />
        </p>
        <b>{t('stats.pages')}</b>
        <p className="sub">{books === 0 ? t('stats.pages.empty') : known === books ? t(books === 1 ? 'stats.pages.one' : 'stats.pages.all', { count: books }) : t('stats.pages.some', { known, count: books })}</p>
      </div>
    </section>
  );
}

const ORBIT = 37;

/** FR-STATS-004: how far the group has travelled through its books: a plane circles the globe. */
export function KilometresWidget({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const { t, locale } = useI18n();
  const [box, seen] = useSeen<HTMLElement>();
  const number = useRef<HTMLSpanElement>(null);
  const trail = useRef<SVGCircleElement>(null);
  const plane = useRef<SVGPathElement>(null);
  const kilometres = groupKilometres(finished);
  const saved = useMemo(() => savedKilometres(finished), [finished]);
  const format = new Intl.NumberFormat(locale);
  const total = format.format(kilometres);
  const rounds = kilometres / AROUND_EARTH;

  useEffect(() => {
    if (!seen) return undefined;
    const digits = new Intl.NumberFormat(locale);
    const show = (km: number) => {
      const turns = km / AROUND_EARTH;
      const angle = turns * 2 * Math.PI - Math.PI / 2;
      if (number.current) number.current.textContent = digits.format(Math.round(km));
      trail.current?.setAttribute('stroke-dasharray', `${String(turns % 1)} 2`);
      plane.current?.setAttribute('transform', `translate(${String(60 + ORBIT * Math.cos(angle))} ${String(46 + ORBIT * Math.sin(angle))}) rotate(${String((angle * 180) / Math.PI + 90)})`);
    };
    if (calm() || kilometres === 0) {
      show(kilometres);
      return undefined;
    }
    const time = flightTime(kilometres);
    let started: number | null = null;
    let frame = requestAnimationFrame(function fly(now) {
      started ??= now;
      const share = (now - started) / time;
      show(flown(kilometres, share));
      if (share < 1) frame = requestAnimationFrame(fly);
    });
    return () => cancelAnimationFrame(frame);
  }, [seen, kilometres, locale]);

  return (
    <section ref={box} className="card widget half" aria-label={t('stats.km')}>
      <svg className="orbit" viewBox="0 0 120 92" aria-hidden="true">
        <circle cx="60" cy="46" r="25" fill="var(--ring-europe)" />
        <path d="M45 34q8-9 15-5t2 9-7 5-3 8-7-6zM66 45q9-3 13 2t-4 13-8-2z" fill="#fff" opacity="0.85" />
        <circle cx="60" cy="46" r={ORBIT} fill="none" stroke="var(--fill)" strokeWidth="4" />
        <circle ref={trail} cx="60" cy="46" r={ORBIT} fill="none" stroke="var(--tint)" strokeWidth="4" strokeLinecap="round" pathLength="1" strokeDasharray="0 2" transform="rotate(-90 60 46)" />
        <path ref={plane} d="M9 0L-6 -6L-3 0L-6 6Z" fill="var(--tint)" stroke="var(--card)" strokeWidth="1.5" transform="translate(60 9)" />
      </svg>
      <p className="widget-number small">
        <span className="visually-hidden">{total}</span>
        <span ref={number} aria-hidden="true">
          {format.format(0)}
        </span>
      </p>
      <b>{t('stats.km')}</b>
      <p className="sub">
        {kilometres === 0
          ? t('stats.km.empty')
          : rounds < 1
            ? t('stats.km.part', { percent: Math.max(1, Math.round(rounds * 100)) })
            : t('stats.km.rounds', { count: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(rounds) })}
      </p>
      {/* FR-STATS-012: the detour made by reading in this order. */}
      {kilometres > 0 && <p className="km-saved">{saved > 0 ? t('stats.km.saved', { km: format.format(saved) }) : t('stats.km.shortest')}</p>}
    </section>
  );
}
