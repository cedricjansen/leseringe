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
