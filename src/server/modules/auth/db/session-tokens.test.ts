import type { DBAdapter, Where } from 'better-auth/adapters';
import { describe, expect, it } from 'vitest';
import { hashSessionTokens, hashToken } from './session-tokens.ts';

/** A minimal in-memory adapter that records what reaches the database. */
function memory() {
  const rows: Record<string, unknown>[] = [];
  const matches = (row: Record<string, unknown>, where: Where[] = []) =>
    where.every((w) => (w.operator === 'in' ? (w.value as unknown[]).includes(row[w.field]) : row[w.field] === w.value));
  const adapter = {
    id: 'memory',
    create: async ({ data }: { data: Record<string, unknown> }) => (rows.push({ ...data }), { ...data }),
    findOne: async ({ where }: { where: Where[] }) => rows.find((r) => matches(r, where)) ?? null,
    findMany: async ({ where }: { where?: Where[] }) => rows.filter((r) => matches(r, where)),
    deleteMany: async ({ where }: { where: Where[] }) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i] ?? {}, where)) rows.splice(i, 1);
      return before - rows.length;
    },
    transaction: async <R>(callback: (trx: unknown) => Promise<R>) => callback(adapter),
  };
  return { rows, adapter: adapter as unknown as DBAdapter };
}

describe('NFR-SEC-016: session tokens are stored only as hashes', () => {
  it('stores the hash, and finds the session by its token', async () => {
    const { rows, adapter } = memory();
    const db = hashSessionTokens(() => adapter)({});
    const created = await db.create<{ token: string; userId: string }>({ model: 'session', data: { token: 'raw-token', userId: 'u1' } });
    expect(created.token).toBe('raw-token');
    expect(rows).toEqual([{ token: hashToken('raw-token'), userId: 'u1' }]);
    expect(await db.findOne({ model: 'session', where: [{ field: 'token', value: 'raw-token' }] })).toEqual({ token: 'raw-token', userId: 'u1' });
    expect(await db.findOne({ model: 'session', where: [{ field: 'token', value: hashToken('raw-token') }] })).toBeNull();
  });

  it('hands out marked hashes for listed sessions, which still delete them', async () => {
    const { rows, adapter } = memory();
    const db = hashSessionTokens(() => adapter)({});
    await db.create({ model: 'session', data: { token: 'a', userId: 'u1' } });
    await db.create({ model: 'session', data: { token: 'b', userId: 'u1' } });
    const listed = await db.findMany<{ token: string }>({ model: 'session', where: [{ field: 'userId', value: 'u1' }] });
    expect(listed.map((s) => s.token)).toEqual([`hash:${hashToken('a')}`, `hash:${hashToken('b')}`]);
    expect(await db.deleteMany({ model: 'session', where: [{ field: 'token', value: listed.map((s) => s.token), operator: 'in' }] })).toBe(2);
    expect(rows).toEqual([]);
  });

  it('leaves other tables alone, also inside transactions', async () => {
    const { rows, adapter } = memory();
    const db = hashSessionTokens(() => adapter)({});
    await db.transaction((trx) => trx.create({ model: 'verification', data: { token: 'x' } }));
    await db.transaction((trx) => trx.create({ model: 'session', data: { token: 'y' } }));
    expect(rows).toEqual([{ token: 'x' }, { token: hashToken('y') }]);
  });
});
