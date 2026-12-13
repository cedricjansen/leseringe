/**
 * Audit events (NFR-LOG-003, NFR-CORE-AUDIT): who did what to which object, with what result.
 * The actor is the user's random ID; nothing else about the person is stored.
 */

export type AuditResult = 'allowed' | 'denied' | 'failed';

export interface AuditEvent {
  readonly actorId: string | null;
  /** module.action, e.g. groups.read */
  readonly action: string;
  readonly targetId: string | null;
  readonly result: AuditResult;
  readonly requestId: string;
}

export interface AuditSink {
  record(event: AuditEvent): Promise<void>;
}

/**
 * Every API route declares its audit behaviour in its config (checked when the route is added):
 * - { action, target? } records an event for every request, target being a route parameter;
 * - false for routes that neither read protected data nor change anything, e.g. the health check.
 *   Their denied requests are still recorded once access checks exist (T04).
 */
export type RouteAudit = { readonly action: string; readonly target?: string } | false;

export const AUDIT_ACTION = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;

/** 2xx/3xx allowed, 4xx denied (refused by checks or validation), 5xx failed. */
export function resultFor(status: number): AuditResult {
  if (status < 400) return 'allowed';
  if (status < 500) return 'denied';
  return 'failed';
}
