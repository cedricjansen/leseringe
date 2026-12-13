import { api } from '../../core/api.ts';
import type { PhotoStore } from '../../core/avatar.tsx';

/** Asked again after this long, when the app comes back to the screen (new group members). */
const STALE_MS = 5 * 60_000;

let versions: Readonly<Record<string, string>> = Object.freeze({});
let loadedAt = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: Readonly<Record<string, string>>): void {
  versions = Object.freeze({ ...next });
  for (const listener of listeners) listener();
}

/** Asks the server whose photos the user may see (FR-PROF-002, FR-GROUP-003). */
export function reloadPhotos(): Promise<void> {
  loading ??= api<{ photos: Record<string, string> }>('GET', 'photos')
    .then((result) => {
      if (result.ok) {
        loadedAt = Date.now();
        set(result.data.photos);
      }
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** One's own photo changed: shown everywhere at once. */
export function setOwnPhoto(userId: string, version: string | null): void {
  set(version ? { ...versions, [userId]: version } : Object.fromEntries(Object.entries(versions).filter(([id]) => id !== userId)));
}

function onVisible(): void {
  if (document.visibilityState === 'visible' && Date.now() - loadedAt > STALE_MS) void reloadPhotos();
}

export const photoStore: PhotoStore = {
  subscribe(changed) {
    listeners.add(changed);
    if (listeners.size === 1) {
      document.addEventListener('visibilitychange', onVisible);
      if (Date.now() - loadedAt > STALE_MS) void reloadPhotos();
    }
    return () => {
      listeners.delete(changed);
      if (listeners.size === 0) document.removeEventListener('visibilitychange', onVisible);
    };
  },
  versions: () => versions,
};
