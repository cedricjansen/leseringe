import { createContext, useContext, type ReactNode } from 'react';
import type { User } from './api.ts';
import type { ComponentType } from 'react';
import type { GroupSwitcherProps, GroupWidgetsProps, PersonViews } from './module.ts';

/** The signed-in user, for screens that show or change the account (FR-ACC-002, FR-ACC-003). */
export interface SessionValue {
  readonly user: User;
  /** Shows a changed name everywhere at once. */
  readonly update: (user: User) => void;
  /** The session has ended on the server: back to the sign-in screen. */
  readonly signedOut: () => void;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a signed-in user.');
  return value;
}

/** A page opened from the Me screen (e.g. Passkeys), shown instead of it until closed. */
export interface MePages {
  readonly open: (page: ReactNode) => void;
  readonly close: () => void;
}

export const MePagesContext = createContext<MePages>({ open: () => undefined, close: () => undefined });

export const useMePages = (): MePages => useContext(MePagesContext);

/** FR-ACC-006: the photo part of "Edit profile", from the module offering it, if any. */
export const ProfilePhotoContext = createContext<{ readonly Photo: ComponentType } | null>(null);

export const useProfilePhoto = (): { readonly Photo: ComponentType } | null => useContext(ProfilePhotoContext);

/** The person views of the enabled module offering them, if any (see WebModule.person). */
export const PersonContext = createContext<PersonViews | null>(null);

export const usePersonViews = (): PersonViews | null => useContext(PersonContext);

/** The group switcher of the enabled module offering it, if any (see WebModule.groupSwitcher). */
export interface GroupSwitcherView {
  readonly Switcher: ComponentType<GroupSwitcherProps>;
}

export const GroupSwitcherContext = createContext<GroupSwitcherView | null>(null);

export const useGroupSwitcher = (): GroupSwitcherView | null => useContext(GroupSwitcherContext);

/** FR-STATS-001: the widgets of the enabled module offering them, and whether there is a Map tab to open pins on. */
export interface GroupWidgetsView {
  readonly Widgets: ComponentType<GroupWidgetsProps>;
  readonly hasMap: boolean;
}

export const GroupWidgetsContext = createContext<GroupWidgetsView | null>(null);

export const useGroupWidgets = (): GroupWidgetsView | null => useContext(GroupWidgetsContext);
