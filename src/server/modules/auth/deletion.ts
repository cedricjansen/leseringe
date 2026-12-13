import type { Queryable } from "../../core/db/pool.ts";

/**
 * FR-ACC-001: what other modules add to deleting an account. Their data mostly goes with the
 * account by itself (ON DELETE CASCADE); a part is needed only for what must be checked or
 * tidied first.
 */
export interface DeletionPart {
  /** Something in the way, with names to show, e.g. groups that would be left without an admin. */
  blocker(
    db: Queryable,
    userId: string,
  ): Promise<{
    readonly error: string;
    readonly names: readonly string[];
  } | null>;
  /** Runs in the deleting transaction, just before the account goes. */
  before?(db: Queryable, userId: string): Promise<void>;
}

export interface AccountDeletion {
  add(part: DeletionPart): void;
}

const registries = new WeakMap<object, DeletionPart[]>();

/** The parts of one app (keyed by its database pool, which every module of it shares). */
export function deletionParts(app: object): DeletionPart[] {
  let parts = registries.get(app);
  if (!parts) registries.set(app, (parts = []));
  return parts;
}

/** A session younger than this may delete its account without signing in again. */
export const FRESH_SESSION_MS = 15 * 60_000;
