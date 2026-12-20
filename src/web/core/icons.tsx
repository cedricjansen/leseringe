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

/** NFR-UX-007: small outline icons that help scanning list rows, each on a tile of its colour. */
const ROW_ICONS = {
  name: ['M16 8a4 4 0 11-8 0 4 4 0 018 0zM4 21c0-9 16-9 16 0', '#5856d6'],
  email: ['M3 6h18v12H3zM3 7l9 6 9-6', '#007aff'],
  password: ['M13 10a4 4 0 11-8 0 4 4 0 018 0zM13 10h8M18 10v3M21 10v2', '#8e8e93'],
  passkeys: ['M12 11v4M8 10a4 4 0 018 0v3a8 8 0 01-1.5 4.5M5 14v-4a7 7 0 0114 0v2', '#34c759'],
  notifications: ['M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0', '#ff3b30'],
  appearance: ['M21 12a9 9 0 11-18 0 9 9 0 0118 0zM12 3v18', '#5856d6'],
  language: ['M21 12a9 9 0 11-18 0 9 9 0 0118 0zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', '#007aff'],
  signOut: ['M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10', '#8e8e93'],
  delete: ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', '#ff3b30'],
  unfinish: ['M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', '#ff9500'],
} as const satisfies Record<string, readonly [string, string]>;

export type RowIconName = keyof typeof ROW_ICONS;

/** The row's text names what the icon shows, so the icon itself is hidden from screen readers. */
export function RowIcon({ name }: { readonly name: RowIconName }) {
  const [path, color] = ROW_ICONS[name];
  return (
    <span className="row-icon" style={{ background: color }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

/** A gear, for settings (FR-ACC-007, the group's settings row). */
export function GearGlyph({ size = 18 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

/** FR-PAGE-001: "more about this", for a book's page. */
export function InfoGlyph({ size = 22 }: { readonly size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0zM12 11v6M12 7.5v.01" />
    </svg>
  );
}
