import { useEffect, useRef, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import type { GroupWidgetsProps } from '../../core/module.ts';
import { useGroupWidgets } from '../../core/session.ts';
import { Skeleton } from '../../core/Skeleton.tsx';
import { onBooksChanged } from '../books/index.ts';
import { pagesRead, type GroupStats } from './journey.ts';
import { BookTower } from './BookTower.tsx';
import { DepartureBoard } from './DepartureBoard.tsx';
import { JourneyWidget } from './Journey.tsx';
import { KilometresWidget, PagesWidget } from './NumberWidgets.tsx';
import { Passport } from './Passport.tsx';
import { ReadingNow } from './ReadingNow.tsx';
import { ScrollHint } from './ScrollHint.tsx';
import { Unexplored } from './Unexplored.tsx';

/**
 * FR-STATS-001: the group's season as widgets of different sizes, below the members. Totals are the
 * group's; nobody is ranked (FR-PROF-004).
 */
export function GroupWidgets({ groupId, groupName, members }: GroupWidgetsProps) {
  const { t, locale } = useI18n();
  const hasMap = useGroupWidgets()?.hasMap ?? false;
  const [stats, setStats] = useState<GroupStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const first = useRef<HTMLDivElement>(null);

  // Also after a pull to refresh (NFR-UX-009).
  useEffect(() => onBooksChanged(() => setChanges((n) => n + 1)), []);
  useEffect(() => {
    let current = true;
    void api<GroupStats>('GET', `stats/groups/${encodeURIComponent(groupId)}`)
      .then((result) => {
        if (!current) return;
        setFailed(!result.ok);
        if (result.ok) setStats(result.data);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [groupId, changes]);

  if (!stats) {
    if (failed) return <p className="sub widgets-failed">{t('stats.failed')}</p>;
    return (
      <Skeleton className="widgets-loading">
        <span className="bone" />
        <span className="bone" />
      </Skeleton>
    );
  }
  const { pages } = pagesRead(stats.finished);
  return (
    <div className="widgets">
      <h2 ref={title} className="widgets-title">
        {t('stats.title')}
      </h2>
      <div ref={first}>
        <ReadingNow reading={stats.reading} hasMap={hasMap} />
      </div>
      <PagesWidget finished={stats.finished} />
      <JourneyWidget finished={stats.finished} members={members} />
      <BookTower finished={stats.finished} />
      <KilometresWidget finished={stats.finished} />
      <Unexplored finished={stats.finished} />
      <DepartureBoard finished={stats.finished} />
      <Passport finished={stats.finished} season={stats.season} groupName={groupName} members={members} />
      <ScrollHint text={pages > 0 ? t('stats.hint', { pages: new Intl.NumberFormat(locale).format(pages) }) : t('stats.hint.empty')} to={title} first={first} />
    </div>
  );
}
