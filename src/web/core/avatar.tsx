import { createContext, useContext, useState, useSyncExternalStore } from 'react';

/** Whose profile photos exist, and in which version (FR-PROF-002); offered by the photos module. */
export interface PhotoStore {
  readonly subscribe: (changed: () => void) => () => void;
  /** User id → photo version, for the people one may see. Stable until it changes. */
  readonly versions: () => Readonly<Record<string, string>>;
}

const NONE: Readonly<Record<string, string>> = Object.freeze({});
const noPhotos: PhotoStore = { subscribe: () => () => undefined, versions: () => NONE };

export const PhotoContext = createContext<PhotoStore | null>(null);

/** User id → photo version; empty while the photos module is off. */
export function usePhotoVersions(): Readonly<Record<string, string>> {
  const store = useContext(PhotoContext) ?? noPhotos;
  return useSyncExternalStore(store.subscribe, store.versions);
}

/** The address of a person's photo, or null if they have none. */
export function photoUrl(userId: string, versions: Readonly<Record<string, string>>): string | null {
  const version = versions[userId];
  return version ? `/api/photos/${encodeURIComponent(userId)}?v=${encodeURIComponent(version)}` : null;
}

/** A person's initial, shown without a photo. */
export function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?';
}

/**
 * A person as a small round picture: their photo, or their initial without one (FR-PROF-002).
 * Decorative: the name is always written next to it.
 */
export function Avatar({ user, size = 'small' }: { readonly user: { readonly id: string; readonly displayName: string }; readonly size?: 'small' | 'large' }) {
  const url = photoUrl(user.id, usePhotoVersions());
  const [broken, setBroken] = useState<string | null>(null);
  const className = `avatar${size === 'large' ? ' large' : ''}`;
  if (url && broken !== url) return <img className={className} src={url} alt="" aria-hidden="true" onError={() => setBroken(url)} />;
  return (
    <span className={className} aria-hidden="true">
      {initialOf(user.displayName)}
    </span>
  );
}
