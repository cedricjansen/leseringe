import { createHash } from 'node:crypto';
import type { DBAdapter, DBTransactionAdapter, Where } from 'better-auth/adapters';

/**
 * NFR-SEC-016: session tokens are stored only as hashes. Better Auth keeps them in plain text and has
 * no option to hash them, so this thin layer between Better Auth and the database hashes the token
 * field of sessions on the way in. The browser keeps the token; the database never sees it.
 *
 * - Creating a session stores the hash and hands Better Auth back the token.
 * - Looking a session up by its token looks up the hash, and returns the token it was asked for.
 * - Sessions read otherwise (e.g. all of a user's) carry "hash:<hash>" instead of a token; given
 *   back to delete them, that hash is used as it is. A token can never be rebuilt from it.
 */
export const hashToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

const MODEL = 'session';
const FIELD = 'token';
const MARK = 'hash:';

function toStored(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value.startsWith(MARK) ? value.slice(MARK.length) : hashToken(value);
}

function mapWhere(model: string, where: Where[] | undefined): Where[] | undefined {
  if (model !== MODEL || !where) return where;
  return where.map((w) =>
    w.field === FIELD ? { ...w, value: Array.isArray(w.value) ? (w.value as string[]).map((v) => toStored(v) as string) : (toStored(w.value) as Where['value']) } : w,
  );
}

/** The token a lookup asked for, if it asked for exactly one. */
function askedToken(where: Where[] | undefined): string | undefined {
  const match = where?.find((w) => w.field === FIELD && (w.operator ?? 'eq') === 'eq' && typeof w.value === 'string');
  const value = match?.value;
  return typeof value === 'string' && !value.startsWith(MARK) ? value : undefined;
}

/** Replaces stored hashes in results: by the token asked for, else by a marked hash. */
function mapResult<T>(model: string, row: T, token?: string): T {
  if (row === null || typeof row !== 'object') return row;
  if (Array.isArray(row)) return row.map((r: unknown) => mapResult(model, r, token)) as T;
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  if (model === MODEL && typeof out[FIELD] === 'string') out[FIELD] = token ?? `${MARK}${out[FIELD] as string}`;
  // Sessions joined into other results (e.g. a user with their sessions).
  const joined = out[MODEL];
  if (joined && typeof joined === 'object') out[MODEL] = mapResult(MODEL, joined);
  return out as T;
}

function wrap<A extends DBTransactionAdapter>(base: A): A {
  return {
    ...base,
    create: async (data) => {
      const raw = data.model === MODEL ? (data.data as Record<string, unknown>)[FIELD] : undefined;
      const stored = typeof raw === 'string' ? { ...data, data: { ...data.data, [FIELD]: hashToken(raw) } } : data;
      return mapResult(data.model, await base.create(stored as typeof data), typeof raw === 'string' ? raw : undefined);
    },
    findOne: async (data) => mapResult(data.model, await base.findOne({ ...data, where: mapWhere(data.model, data.where) ?? [] }), askedToken(data.where)),
    findMany: async (data) => mapResult(data.model, await base.findMany({ ...data, where: mapWhere(data.model, data.where) })),
    count: async (data) => base.count({ ...data, where: mapWhere(data.model, data.where) }),
    update: async (data) => {
      if (data.model === MODEL && FIELD in data.update) throw new Error('Session tokens are never changed in place.');
      return mapResult(data.model, await base.update({ ...data, where: mapWhere(data.model, data.where) ?? [] }), askedToken(data.where));
    },
    updateMany: async (data) => {
      if (data.model === MODEL && FIELD in data.update) throw new Error('Session tokens are never changed in place.');
      return base.updateMany({ ...data, where: mapWhere(data.model, data.where) ?? [] });
    },
    delete: async (data) => base.delete({ ...data, where: mapWhere(data.model, data.where) ?? [] }),
    deleteMany: async (data) => base.deleteMany({ ...data, where: mapWhere(data.model, data.where) ?? [] }),
    consumeOne: async (data) => mapResult(data.model, await base.consumeOne({ ...data, where: mapWhere(data.model, data.where) ?? [] }), askedToken(data.where)),
    incrementOne: async (data) =>
      mapResult(data.model, await base.incrementOne({ ...data, where: mapWhere(data.model, data.where) ?? [] }), askedToken(data.where)),
  } as A;
}

/** Wraps a Better Auth database adapter so that session tokens are stored only as hashes. */
export function hashSessionTokens<O>(factory: (options: O) => DBAdapter): (options: O) => DBAdapter {
  return (options) => {
    const base = factory(options);
    const wrapped = wrap(base);
    return { ...wrapped, transaction: (callback) => base.transaction((trx) => callback(wrap(trx))) } as DBAdapter;
  };
}
