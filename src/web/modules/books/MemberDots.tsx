import { useEffect, useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { useRefresh } from '../../core/refresh.ts';
import { groupSeason, type GroupSeason } from './data.ts';
import { RingDots, Rings } from './Rings.tsx';
import { RINGS } from './types.ts';

/** Loads the season of a group, shared by every member's badge and the season card. */
function useGroupSeason(groupId: string): GroupSeason | null {
  const [season, setSeason] = useState<{ readonly for: string; readonly data: GroupSeason } | null>(null);
  // NFR-UX-009: after a pull, asked again (the cache is cleared with it).
  const refresh = useRefresh();
  useEffect(() => {
    let current = true;
    void groupSeason(groupId).then((data) => current && setSeason({ for: groupId, data }));
    return () => {
      current = false;
    };
  }, [groupId, refresh]);
  return season?.for === groupId ? season.data : null;
}

/** NFR-UI-003, FR-PROF-004: a member's books finished this season and filled rings, as dots next to their name. */
export function MemberDots({ groupId, userId }: { readonly groupId: string; readonly userId: string }) {
  const { t } = useI18n();
  const season = useGroupSeason(groupId);
  if (!season) return <span className="dots" aria-hidden="true" />;
  const finished = season.finished[userId] ?? 0;
  return (
    <span className="member-season">
      <span className="sub">{finished === 1 ? t('books.group.finishedOne') : t('books.group.finished', { count: finished })}</span>
      <RingDots filled={season.rings[userId] ?? []} />
    </span>
  );
}

/**
 * FR-PROF-004: the group's season together: the rings filled by anyone in it, and the books all
 * finished. Nobody is ranked (owner's decision, 20 December 2026).
 */
export function GroupSeasonCard({ groupId }: { readonly groupId: string }) {
  const { t } = useI18n();
  const season = useGroupSeason(groupId);
  if (!season?.season) return null;
  const filled = RINGS.filter((ring) => Object.values(season.rings).some((rings) => rings.includes(ring)));
  const books = Object.values(season.finished).reduce((sum, n) => sum + n, 0);
  return (
    <>
      <p className="section-title">{t('books.group.together', { season: season.season })}</p>
      <div className="card profile-rings">
        <Rings filled={filled} pop={null} />
        <p className="sub season-line">{t(books === 1 ? 'books.group.summaryOne' : 'books.group.summary', { count: filled.length, books })}</p>
      </div>
    </>
  );
}
