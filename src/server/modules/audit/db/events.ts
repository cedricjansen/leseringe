import type { AuditEvent, AuditResult } from '../../../core/audit.ts';
import type { Queryable } from '../../../core/db/pool.ts';

export interface StoredAuditEvent extends AuditEvent {
  readonly time: Date;
}

interface Row {
  time: Date;
  actor_id: string | null;
  action: string;
  target_id: string | null;
  result: AuditResult;
  request_id: string;
}

export async function appendEvent(db: Queryable, event: AuditEvent): Promise<void> {
  await db.query('INSERT INTO audit_events (actor_id, action, target_id, result, request_id) VALUES ($1, $2, $3, $4, $5)', [
    event.actorId,
    event.action,
    event.targetId,
    event.result,
    event.requestId,
  ]);
}

/** Removes events older than 12 months (NFR-LOG-005). Returns how many were removed. */
export async function removeExpiredEvents(db: Queryable): Promise<number> {
  const result = await db.query("DELETE FROM audit_events WHERE time < now() - interval '12 months'");
  return result.rowCount ?? 0;
}

export async function eventsForRequest(db: Queryable, requestId: string): Promise<StoredAuditEvent[]> {
  const result = await db.query<Row>(
    'SELECT time, actor_id, action, target_id, result, request_id FROM audit_events WHERE request_id = $1 ORDER BY id',
    [requestId],
  );
  return result.rows.map((r) => ({
    time: r.time,
    actorId: r.actor_id,
    action: r.action,
    targetId: r.target_id,
    result: r.result,
    requestId: r.request_id,
  }));
}
