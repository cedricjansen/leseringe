import { useEffect, useState } from 'react';
import { groupRings } from './data.ts';
import { RingDots } from './Rings.tsx';

/** NFR-UI-003: a group member's filled rings this season, as dots next to their name. */
export function MemberDots({ groupId, userId }: { readonly groupId: string; readonly userId: string }) {
  const [rings, setRings] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let current = true;
    void groupRings(groupId).then((all) => current && setRings(all[userId] ?? []));
    return () => {
      current = false;
    };
  }, [groupId, userId]);
  return rings ? <RingDots filled={rings} /> : <span className="dots" aria-hidden="true" />;
}
