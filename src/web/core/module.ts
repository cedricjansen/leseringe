import type { BookRef } from './navigate.ts';
import type { ComponentType } from 'react';
import type { User } from './api.ts';
import type { PhotoStore } from './avatar.tsx';

/** What the shell gives a sign-in screen. */
export interface SignInProps {
  /** The invitation link this tab was opened with (FR-AUTH-006): only with one can an account be made. */
  readonly invitation: string | null;
  /** FR-AUTH-004: whether sign-in with Google is offered. */
  readonly google: boolean;
  readonly onSignedIn: (user: User) => void;
}

/** NFR-UI-002: the tab bar, in this order. "me" belongs to the shell and is always there. */
export const TABS = ['activity', 'map', 'add', 'group', 'me'] as const;
export type TabId = (typeof TABS)[number];
export type ModuleTab = Exclude<TabId, 'me'>;

export interface Screen {
  /** The tab this screen fills. */
  readonly tab: ModuleTab;
  readonly component: ComponentType;
}

/**
 * The screens of a feature module. Its name matches the server module of the same name;
 * the screens show only while that module is enabled in config/app.yaml (NFR-CFG-001).
 */
/**
 * How a person is shown by other modules (FR-PROF-001, NFR-UI-003), offered by one module.
 * The Group tab, for instance, shows a member's badge and opens their profile.
 */
export interface PersonViews {
  /** A person's profile, as a page of its own. */
  readonly Profile: ComponentType<{ readonly userId: string }>;
  /** A small mark next to a person in a group's list, e.g. their filled rings as dots. */
  readonly Badge: ComponentType<{ readonly groupId: string; readonly userId: string }>;
  /** FR-PROF-004: the group's season together, above its members. */
  readonly GroupSeason?: ComponentType<{ readonly groupId: string }>;
}

/** FR-GROUP-004: a switcher for the group a screen shows; `value` is a group's id or ALL_GROUPS. */
export interface GroupSwitcherProps {
  readonly value: string | null;
  /** Called with the group shown: on the user's choice, and once the remembered one is resolved. */
  readonly onChange: (value: string) => void;
  /** Offer "all my groups" (board and map). */
  readonly allowAll: boolean;
}

/** FR-STATS-001: what a group's page gives the widgets below its members. */
export interface GroupWidgetsProps {
  readonly groupId: string;
  readonly groupName: string;
  readonly members: readonly { readonly id: string; readonly displayName: string }[];
}

/** FR-STATUS-002, FR-STATUS-003: what the shell gives the status row. */
export interface StatusBarProps {
  readonly openTab: (tab: TabId) => void;
  readonly onState?: (state: StatusState) => void;
}

export type StatusState = 'loading' | 'reading' | 'idle';

/** FR-BOARD-007: tabs with a dot, and what it says ("new activity"). */
export type TabDots = Partial<Record<ModuleTab, string>>;
export interface TabDotsProps {
  readonly onDots: (dots: TabDots) => void;
}

/** FR-PAGE-001: what the shell gives a book's page. */
export interface BookPageProps {
  readonly book: BookRef;
  /** Back to the screen it was opened from, named after it. */
  readonly back: { readonly label: string; readonly onClick: () => void };
}

export interface WebModule {
  readonly name: string;
  readonly screens: readonly Screen[];
  /** FR-ACC-007: shown on the Me screen, the profile overview, in registry order. */
  readonly meSection?: ComponentType;
  /** FR-ACC-007: shown on the Settings screen above the language choice, e.g. the account. */
  readonly settingsSection?: ComponentType;
  /** NFR-UI-014: shown last in Settings, below the language: destructive actions. */
  readonly settingsEnd?: ComponentType;
  /** FR-ACC-006: the photo part of the "Edit profile" sheet. */
  readonly profilePhoto?: ComponentType;
  /** The group switcher at the top of screens that show one group or all (NFR-UI-002). */
  readonly groupSwitcher?: ComponentType<GroupSwitcherProps>;
  /**
   * A row attached to the tab bar, e.g. the book being read (FR-STATUS-002). It reports whether
   * it shows something ("reading"), or nothing because there is nothing to show ("idle").
   */
  readonly statusBar?: ComponentType<StatusBarProps>;
  /** Views of a person for other modules' screens. */
  readonly person?: PersonViews;
  /** FR-STATS-001: widgets about a group, below its members. */
  readonly groupWidgets?: ComponentType<GroupWidgetsProps>;
  /** FR-PAGE-001: a book's page, shown over the current tab (one module offers it). */
  readonly bookPage?: ComponentType<BookPageProps>;
  /** FR-PROF-002: whose profile photos exist, for every Avatar in the app. */
  readonly photos?: PhotoStore;
  /**
   * FR-BOARD-007: an invisible watcher, while someone is signed in, that names the tabs which
   * show a dot, each with what the dot says to screen readers.
   */
  readonly tabDots?: ComponentType<TabDotsProps>;
  /** A sign-in module's screen, shown while nobody is signed in (NFR-EXT-002). */
  readonly signIn?: ComponentType<SignInProps>;
}

export type WebRegistry = readonly WebModule[];

/** Screens of the modules the server reports as enabled, one per tab. */
export function enabledScreens(registry: WebRegistry, enabledModules: readonly string[]): Screen[] {
  const screens = registry.filter((m) => enabledModules.includes(m.name)).flatMap((m) => m.screens);
  for (const tab of TABS) {
    if (screens.filter((s) => s.tab === tab).length > 1) throw new Error(`Two enabled modules fill the "${tab}" tab.`);
  }
  return screens;
}

/** The tabs to show, in tab bar order: those with an enabled screen, and always "me". */
export function visibleTabs(screens: readonly Screen[]): TabId[] {
  return TABS.filter((tab) => tab === 'me' || screens.some((s) => s.tab === tab));
}

/** The tab named by the address, e.g. /map, or the first tab. */
export function tabFromPath(path: string, tabs: readonly TabId[]): TabId {
  const name = path.replace(/^\/+/, '').split(/[/?#]/)[0] ?? '';
  return tabs.find((tab) => tab === name) ?? tabs[0] ?? 'me';
}
