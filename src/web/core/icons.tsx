import type { TabId } from './module.ts';

/** Tab icons, drawn as simple outlines (no Apple-only icon set, NFR-UI-001). */
const PATHS: Record<TabId, string> = {
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  map: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  add: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0zM12 7v10M7 12h10',
  group: 'M12.5 8a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0zM2.5 20c0-8 13-8 13 0M16 5a3.5 3.5 0 010 6.5M18 15c3 .5 3.5 3 3.5 5',
  me: 'M16 8a4 4 0 11-8 0 4 4 0 018 0zM4 21c0-9 16-9 16 0',
};

/** NFR-UI-005: Add sits in the bar as a filled round button, so its icon is the plus alone. */
const PLUS = 'M12 5v14M5 12h14';

export function TabIcon({ tab }: { readonly tab: TabId }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={tab === 'add' ? PLUS : PATHS[tab]} />
    </svg>
  );
}
