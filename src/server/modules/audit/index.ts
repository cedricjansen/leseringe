import type { AuditSink } from '../../core/audit.ts';
import type { Pool } from '../../core/db/pool.ts';
import { defineModule } from '../../core/module.ts';
import { appendEvent, removeExpiredEvents } from './db/events.ts';

export { eventsForRequest, type StoredAuditEvent } from './db/events.ts';

/** Stores audit events in the database (~/logs on Uberspace is not backed up). */
export function databaseAuditSink(db: Pool): AuditSink {
  return { record: (event) => appendEvent(db, event) };
}

const DAY = 24 * 60 * 60 * 1000;

/** Core module: the audit log and its 12-month retention (NFR-LOG-003, NFR-LOG-005). No settings: nothing can weaken it. */
export const auditModule = defineModule({
  name: 'audit',
  core: true,
  jobs: (ctx) => [
    {
      name: 'retention',
      intervalMs: DAY,
      runOnStart: true,
      run: async () => {
        await removeExpiredEvents(ctx.db);
      },
    },
  ],
});
