import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import type { SeasonBook } from './journey.ts';
import { boardLine, CELLS, flap, flapsUntil, topCountries } from './topCountries.ts';
import { calm, useSeen } from './useSeen.ts';

const flag = (code: string) => String.fromCodePoint(...Array.from(code, (letter) => 0x1f1a5 + letter.charCodeAt(0)));

/** FR-STATS-005: the group's top countries on an airport's departure board, whose letters flip until they are right. */
export function DepartureBoard({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const { t, locale } = useI18n();
  const [box, seen] = useSeen<HTMLElement>();
  const countries = useMemo(() => topCountries(finished, locale), [finished, locale]);
  const last = flapsUntil(Math.max(0, countries.length - 1), CELLS) + 6;
  const [tick, setTick] = useState(() => (calm() ? Infinity : 0));
  useEffect(() => {
    if (!seen || tick >= last) return undefined;
    const timer = setTimeout(() => setTick((n) => n + 1), 70);
    return () => clearTimeout(timer);
  }, [seen, tick, last]);

  const cell = (end: string, row: number, column: number, className = '') => {
    const shown = flap(end, row, column, tick);
    return (
      <span key={column} className={`flap${className}${seen && tick < flapsUntil(row, column) ? ' turning' : ''}`}>
        {shown}
      </span>
    );
  };
  return (
    <section ref={box} className="card widget" aria-label={t('stats.top')}>
      <h2 className="widget-title">{t('stats.top')}</h2>
      {countries.length === 0 ? (
        <p className="sub">{t('stats.top.empty')}</p>
      ) : (
        <>
          <ol className="visually-hidden">
            {countries.map(({ code, name, books }) => (
              <li key={code}>{`${name}: ${t(books === 1 ? 'stats.top.one' : 'stats.top.books', { count: books })}`}</li>
            ))}
          </ol>
          <div className="departures" aria-hidden="true">
            {countries.map(({ code, name, books }, row) => (
              <div key={code} className="departure">
                <span className="departure-flag">{flag(code)}</span>
                {boardLine(name, locale).map((letter, column) => cell(letter, row, column))}
                {cell(String(books), row, CELLS, ' count')}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
