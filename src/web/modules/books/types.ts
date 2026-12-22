/** A book as the server sends it (T10, T11). */
export interface Book {
  readonly id: string;
  readonly title: string;
  readonly author: string | null;
  readonly coverUrl: string | null;
  readonly ring: string;
  readonly country: string | null;
  readonly status: 'started' | 'finished';
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly rating: number | null;
  readonly review: string | null;
  readonly season: number | null;
  /** FR-BOOK-017: null only for books added before this was asked. */
  readonly pages: number | null;
  /** FR-PAGE-002: the ISBN it was started with, when known. */
  readonly isbn?: string | null;
}

export interface Regions {
  readonly rings: readonly string[];
  readonly countries: Readonly<Record<string, readonly string[]>>;
}

/** FR-PROF-001: a profile for one season. */
export interface Profile {
  readonly user: { readonly id: string; readonly displayName: string; readonly you: boolean };
  readonly season: number;
  readonly seasons: readonly number[];
  readonly rings: readonly string[];
  readonly reading: readonly Book[];
  readonly finished: readonly Book[];
  /** FR-LIST-008: what someone else wants to read; left out for one's own profile. */
  readonly list?: readonly (Pick<Book, 'id' | 'title' | 'author' | 'coverUrl' | 'country' | 'pages'> & { readonly ring: string | null; readonly isbn: string | null })[];
}

/** FR-RING-003: the rings in their fixed order. */
export const RINGS = ['europe', 'asia', 'africa', 'oceania', 'americas'] as const;
