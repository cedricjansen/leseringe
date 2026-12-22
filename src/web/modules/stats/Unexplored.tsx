import { useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { RINGS } from '../map/index.ts';
import type { SeasonBook } from './journey.ts';
import { ringOf, unexplored } from './regions.ts';
import { MAP_HEIGHT, MAP_WIDTH } from './world.ts';
import { WorldDots } from './WorldDots.tsx';

/** FR-STATS-009: the parts of the world the group has not read yet; a tap lists them. Names no person. */
export function Unexplored({ finished }: { readonly finished: readonly SeasonBook[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { regions, rings } = unexplored(finished);
  const left = regions.length === 0 ? t('stats.unexplored.none') : t(regions.length === 1 ? 'stats.unexplored.one' : 'stats.unexplored.count', { count: regions.length });
  const map = (
    <svg className="world" viewBox={`0 0 ${String(MAP_WIDTH)} ${String(MAP_HEIGHT)}`} aria-hidden="true">
      <WorldDots unread={regions} />
    </svg>
  );
  return (
    <section className="card widget half" aria-label={t('stats.unexplored')}>
      <button type="button" className="widget-tile" onClick={() => setOpen(true)}>
        <span className="widget-title">{t('stats.unexplored')}</span>
        {map}
        <b>{left}</b>
      </button>
      {open && (
        <Sheet title={t('stats.unexplored')} onClose={() => setOpen(false)}>
          {map}
          {regions.length === 0 && <p className="sub">{t('stats.unexplored.done')}</p>}
          {RINGS.map((ring) => {
            const open_ = regions.filter((region) => ringOf(region) === ring);
            return (
              open_.length > 0 && (
                <div key={ring} className="unexplored-ring">
                  <h3>
                    <i style={{ background: `var(--ring-${ring})` }} />
                    {t(`books.ring.${ring}`)}
                    {rings.includes(ring) && <span className="sub"> {t('stats.unexplored.ring')}</span>}
                  </h3>
                  <ul>
                    {open_.map((region) => (
                      <li key={region}>{t(`stats.region.${region}`)}</li>
                    ))}
                  </ul>
                </div>
              )
            );
          })}
        </Sheet>
      )}
    </section>
  );
}
