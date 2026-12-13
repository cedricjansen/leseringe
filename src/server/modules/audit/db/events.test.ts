import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../../tests/db.ts';
import { appendEvent, eventsForRequest, removeExpiredEvents } from './events.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  database = await testDatabase();
});
afterAll(async () => {
  await database.drop();
});

const event = () => ({ actorId: randomUUID(), action: 'groups.read', targetId: randomUUID(), result: 'allowed' as const, requestId: randomUUID() });

describe('NFR-LOG-003: audit events', () => {
  it('store time, random actor ID, action, target ID, result and request ID', async () => {
    const e = event();
    await appendEvent(database.pool, e);
    const [stored] = await eventsForRequest(database.pool, e.requestId);
    expect(stored).toMatchObject(e);
    expect(stored?.time).toBeInstanceOf(Date);
  });

  it('have no column for anything else', async () => {
    const columns = await database.pool.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'audit_events' ORDER BY ordinal_position",
    );
    expect(columns.rows.map((c) => c.column_name)).toEqual(['id', 'time', 'actor_id', 'action', 'target_id', 'result', 'request_id']);
  });

  it('refuse unknown results and malformed actions', async () => {
    await expect(appendEvent(database.pool, { ...event(), result: 'maybe' as never })).rejects.toThrow(/check constraint/);
    await expect(appendEvent(database.pool, { ...event(), action: "x'; DROP TABLE audit_events" })).rejects.toThrow(/check constraint/);
  });
});

describe('NFR-LOG-005: the app can only append; events are kept 12 months', () => {
  it('refuses changing or deleting a recent event, and emptying the table', async () => {
    const e = event();
    await appendEvent(database.pool, e);
    await expect(database.pool.query("UPDATE audit_events SET result = 'denied' WHERE request_id = $1", [e.requestId])).rejects.toThrow(
      /can only be added/,
    );
    await expect(database.pool.query('DELETE FROM audit_events WHERE request_id = $1', [e.requestId])).rejects.toThrow(/can only be added/);
    await expect(database.pool.query('TRUNCATE audit_events')).rejects.toThrow(/can only be added/);
    expect(await eventsForRequest(database.pool, e.requestId)).toHaveLength(1);
  });

  it('removes events older than 12 months, and only those', async () => {
    const old = event();
    const recent = event();
    await database.pool.query(
      "INSERT INTO audit_events (time, actor_id, action, target_id, result, request_id) VALUES (now() - interval '12 months 1 day', $1, 'groups.read', NULL, 'allowed', $2)",
      [old.actorId, old.requestId],
    );
    await database.pool.query(
      "INSERT INTO audit_events (time, actor_id, action, target_id, result, request_id) VALUES (now() - interval '11 months', $1, 'groups.read', NULL, 'allowed', $2)",
      [recent.actorId, recent.requestId],
    );
    expect(await removeExpiredEvents(database.pool)).toBe(1);
    expect(await eventsForRequest(database.pool, old.requestId)).toEqual([]);
    expect(await eventsForRequest(database.pool, recent.requestId)).toHaveLength(1);
  });
});
