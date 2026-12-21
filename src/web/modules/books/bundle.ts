/** FR-BOARD-009: the fewest entries that make a bundle, and the longest time one may span. */
export const BUNDLE_MIN = 3;
const BUNDLE_SPAN = 7 * 24 * 60 * 60 * 1000;

interface Entry {
  readonly id: string;
  readonly kind: string;
  readonly at: string;
  readonly user: { readonly id: string };
}

/** One entry on its own, or a bundle of entries; a bundle is known by its newest entry's ID. */
export type Item<E extends Entry> = { readonly event: E } | { readonly id: string; readonly kind: 'started' | 'finished'; readonly events: readonly E[] };

const bundles = (kind: string): kind is 'started' | 'finished' => kind === 'started' || kind === 'finished';

/**
 * FR-BOARD-009: entries of the same kind by the same person that follow each other directly,
 * 3 or more within 7 days, become one bundle. Entries come newest first. A run is cut where the
 * "new" divider (FR-BOARD-007) goes, so the divider never falls inside a bundle.
 */
export function bundled<E extends Entry>(events: readonly E[], divider: string | null): Item<E>[] {
  const items: Item<E>[] = [];
  let run: E[] = [];
  const close = () => {
    const [first] = run;
    if (first && run.length >= BUNDLE_MIN && bundles(first.kind)) items.push({ id: first.id, kind: first.kind, events: run });
    else for (const event of run) items.push({ event });
    run = [];
  };
  for (const event of events) {
    const first = run[0];
    const joins =
      first !== undefined &&
      bundles(event.kind) &&
      event.kind === first.kind &&
      event.user.id === first.user.id &&
      event.id !== divider &&
      new Date(first.at).getTime() - new Date(event.at).getTime() <= BUNDLE_SPAN;
    if (!joins) close();
    run.push(event);
  }
  close();
  return items;
}
