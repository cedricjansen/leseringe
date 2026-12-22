export interface AppInfo {
  readonly version: string;
  readonly modules: readonly string[];
}

/** The signed-in user, as the server shows them. */
export interface User {
  readonly id: string;
  readonly displayName: string;
  readonly language: string | null;
}

export interface Session {
  readonly user: User | null;
  /** FR-AUTH-004: whether this app offers sign-in with Google. */
  readonly google?: boolean;
}

export interface ApiResult<T> {
  readonly ok: boolean;
  readonly status: number;
  /** The answer, or for errors { error: '<code>' }; "wait" errors say for how many seconds. */
  readonly data: T & { readonly error?: string; readonly retryAfter?: number };
}

/** Calls the app's API on the same origin; the session cookie goes along automatically. */
/** NFR-UX-009: requests on their way, so a pull's loader spins until the screen has its data. */
let inFlight = 0;
export const requestsInFlight = (): number => inFlight;

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
  inFlight++;
  try {
    return await ask<T>(method, path, body);
  } finally {
    inFlight--;
  }
}

/** FR-ACC-002: told whenever the server refuses for want of a session, e.g. one ended elsewhere. */
const refusedListeners = new Set<() => void>();
export function onRefused(listener: () => void): () => void {
  refusedListeners.add(listener);
  return () => refusedListeners.delete(listener);
}

async function ask<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
  const response = await fetch(`/api/${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = { error: 'unexpected' };
  }
  if (response.status === 401) for (const listener of refusedListeners) listener();
  return { ok: response.ok, status: response.status, data: data as T & { error?: string; retryAfter?: number } };
}

export async function fetchInfo(): Promise<AppInfo> {
  const result = await api<AppInfo>('GET', 'system/info');
  if (!result.ok) throw new Error(`Request failed with status ${String(result.status)}`);
  return result.data;
}

export async function fetchSession(): Promise<Session> {
  const result = await api<Session>('GET', 'auth/session');
  if (!result.ok) throw new Error(`Request failed with status ${String(result.status)}`);
  return result.data;
}
