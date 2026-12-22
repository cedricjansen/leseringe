import { useMemo, useRef, useState } from 'react';
import { nudge } from '../../core/haptics.ts';
import { useI18n } from '../../core/i18n.ts';
import { groupKilometres, pagesRead, type SeasonBook } from './journey.ts';
import { savedKilometres } from './shortest.ts';
import { bigNumber, HOME, nameOf, pickComparison, spaceWords } from './space.ts';
import { SpaceScene } from './SpaceScene.tsx';
import { useSeen } from './useSeen.ts';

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

/** Shown since the app was opened: no comparison comes back before all have had their turn. */
const shownBefore = new Set<string>();

/**
 * FR-STATS-004, FR-STATS-014: how far the group has travelled through its books, compared with things
 * in space. A tap brings another comparison. The words have their fixed room, so the page never moves.
 */
export function KilometresWidget({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const kilometres = groupKilometres(finished);
  const saved = useMemo(() => savedKilometres(finished), [finished]);
  // Other kilometres are another trip.
  return <SpaceTrip key={kilometres} kilometres={kilometres} saved={saved} />;
}

function SpaceTrip({ kilometres, saved }: { readonly kilometres: number; readonly saved: number }) {
  const { t, locale } = useI18n();
  const [box, seen] = useSeen<HTMLElement>(0.6, 1800);
  const number = useRef<HTMLSpanElement>(null);
  const choose = () => ({ comparison: kilometres > 0 ? pickComparison(shownBefore, kilometres) : HOME, ownJoke: Math.random() < 0.5 });
  const [shown, setShown] = useState(() => ({ ...choose(), round: 0 }));
  const { comparison, ownJoke, round } = shown;
  const format = new Intl.NumberFormat(locale);
  const total = format.format(kilometres);
  const { text, joke } = spaceWords(comparison, kilometres, locale, t, ownJoke);
  // FR-STATS-012: the detour made by reading in this order, where there is no joke.
  const detour = saved > 0 ? t('stats.km.saved', { km: format.format(saved) }) : t('stats.km.shortest');
  const words = (
    <span className="space-words">
      <span className="widget-number small">
        <span className="visually-hidden">{total}</span>
        <span ref={number} aria-hidden="true">
          {format.format(0)}
        </span>
      </span>
      <b>{t('stats.km')}</b>
      <span className="space-comparison">{kilometres === 0 ? t('stats.km.empty') : text}</span>
      {kilometres > 0 && <span className="space-joke">{joke ?? detour}</span>}
    </span>
  );
  const scene = (
    <SpaceScene
      key={round}
      comparison={comparison}
      kilometres={kilometres}
      play={seen}
      words={{ you: t('stats.space.you'), lapse: t('stats.space.lapse'), km: (km) => t('stats.space.km', { km: bigNumber(km >= 1e6 ? Number(km.toPrecision(3)) : Math.round(km), locale, t) }) }}
      onShare={(share) => {
        if (number.current) number.current.textContent = format.format(Math.round(kilometres * share));
      }}
    />
  );
  return (
    <section ref={box} className="card widget half widget-space" aria-label={t('stats.km')}>
      {kilometres === 0 ? (
        <div className="space-trip">
          {scene}
          {words}
        </div>
      ) : (
        <button
          type="button"
          className="space-trip"
          data-comparison={nameOf(comparison)}
          onClick={() => {
            nudge();
            setShown({ ...choose(), round: round + 1 });
          }}
        >
          {scene}
          {words}
        </button>
      )}
    </section>
  );
}
