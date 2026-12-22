/**
 * Invitation links (FR-AUTH-006, NFR-SEC-022): /join#<token>. The token sits after "#", so the
 * browser never sends it to the server in an address. On opening, it is kept for this tab only
 * and taken out of the address bar at once.
 */
const KEY = 'or.invitation';
export const INVITATION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Why the last sign-in with Google failed (?error=… on return), read once. */
let returnedError: string | null = null;

/**
 * FR-AUTH-004: the app's address after Google. A new account made with the link is in its group
 * (?joined=1), so the link is used up; a failure brings ?error=<code>. Both leave the address bar.
 */
export function captureReturn(location: Location = window.location, history: History = window.history): void {
  const params = new URLSearchParams(location.search);
  if (!params.has('joined') && !params.has('error')) return;
  if (params.get('joined') === '1') clearInvitation();
  const error = params.get('error');
  returnedError = error && /^[a-z_]{1,64}$/.test(error) ? error : null;
  history.replaceState(null, '', location.pathname);
}

/** The error Google's return brought, until it has been shown. */
export function peekReturnedError(): string | null {
  return returnedError;
}

export function clearReturnedError(): void {
  returnedError = null;
}

/** Keeps the token of an opened invitation link, and shows the Group tab's address instead. */
export function captureInvitation(location: Location = window.location, history: History = window.history): void {
  if (location.pathname.replace(/\/+$/, '') !== '/join') return;
  const token = location.hash.slice(1);
  if (INVITATION_TOKEN.test(token)) store()?.setItem(KEY, token);
  history.replaceState(null, '', '/group');
}

/** The invitation this tab was opened with, until it is used or dismissed. */
export function pendingInvitation(): string | null {
  const token = store()?.getItem(KEY) ?? null;
  return token && INVITATION_TOKEN.test(token) ? token : null;
}

export function clearInvitation(): void {
  store()?.removeItem(KEY);
}

/** What a link leads to, as the server shows it before signing up or joining. */
export interface InvitationPreview {
  /** The group's name; null for the first admin's link. */
  readonly groupName: string | null;
  readonly admin: boolean;
}

/** FR-GROUP-015: the links this device made, for one account; the server knows only their hashes. */
const MADE = 'or.links';
interface MadeLink {
  readonly id: string;
  readonly token: string;
  readonly expiresAt: string;
}
interface MadeLinks {
  readonly user: string;
  readonly links: Readonly<Record<string, MadeLink>>;
}

function madeLinks(): MadeLinks | null {
  try {
    const made = JSON.parse(localStorage.getItem(MADE) ?? 'null') as MadeLinks | null;
    return made && typeof made.user === 'string' && typeof made.links === 'object' ? made : null;
  } catch {
    return null;
  }
}

function saveLinks(made: MadeLinks): void {
  try {
    if (Object.keys(made.links).length > 0) localStorage.setItem(MADE, JSON.stringify(made));
    else localStorage.removeItem(MADE);
  } catch {
    // Private mode: the link can be shown only until the page closes.
  }
}

export function rememberLink(userId: string, groupId: string, link: MadeLink): void {
  const made = madeLinks();
  saveLinks({ user: userId, links: { ...(made?.user === userId ? made.links : {}), [groupId]: link } });
}

/** The token of the group's current link, if this account made it on this device and it still runs. */
export function rememberedLink(userId: string, groupId: string, linkId: string, now = Date.now()): string | null {
  const made = madeLinks();
  if (!made) return null;
  if (made.user !== userId) {
    forgetLinks();
    return null;
  }
  const link = made.links[groupId];
  if (!link) return null;
  if (link.id !== linkId || !(Date.parse(link.expiresAt) > now) || !INVITATION_TOKEN.test(link.token)) {
    forgetLink(groupId);
    return null;
  }
  return link.token;
}

export function forgetLink(groupId: string): void {
  const made = madeLinks();
  if (made) saveLinks({ user: made.user, links: Object.fromEntries(Object.entries(made.links).filter(([id]) => id !== groupId)) });
}

/** On signing out: nothing stays behind. */
export function forgetLinks(): void {
  try {
    localStorage.removeItem(MADE);
  } catch {
    // Nothing was kept.
  }
}
