/**
 * Structured logging to stdout (NFR-LOG-001). Only allow-listed fields are written (NFR-LOG-002,
 * NFR-LOG-004): never names, emails, IP addresses, book titles, reviews, emojis, request bodies,
 * headers, query strings, passwords, codes or tokens. Each entry is one JSON line, so input can
 * never start a new line or forge an entry (NFR-SEC-012).
 */

export interface LogFields {
  readonly event: 'request' | 'error' | 'start' | 'job_error' | 'audit_error' | 'mail_error' | 'push_error' | 'push_info' | `auth_${'error' | 'warn' | 'info' | 'debug'}`;
  /** Random ID of the request, also stored with its audit events. */
  readonly reqId?: string;
  readonly method?: string;
  /** The route pattern, e.g. /api/groups/:id; never the actual address. */
  readonly route?: string | null;
  readonly status?: number;
  readonly ms?: number;
  /** Class and code of an error; never its message, which may contain input. */
  readonly errorType?: string;
  readonly errorCode?: string;
  readonly job?: string;
  readonly version?: string;
  readonly port?: number;
}

export const LOG_FIELDS = ['time', 'level', 'event', 'reqId', 'method', 'route', 'status', 'ms', 'errorType', 'errorCode', 'job', 'version', 'port'] as const;

const ALLOWED = new Set<string>(LOG_FIELDS);
const MAX_TEXT = 120;

export type LogSink = (line: string) => void;

export interface Logger {
  info(fields: LogFields): void;
  error(fields: LogFields): void;
}

function clean(value: unknown): string | number | null | undefined {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 10) / 10 : undefined;
  if (typeof value === 'string') return value.slice(0, MAX_TEXT);
  return undefined;
}

export function createLogger(sink: LogSink = (line) => process.stdout.write(`${line}\n`)): Logger {
  const write = (level: 'info' | 'error', fields: LogFields) => {
    const entry: Record<string, unknown> = { time: new Date().toISOString(), level };
    for (const [key, value] of Object.entries(fields)) {
      // Fields outside the allow-list are dropped, even if the type system was bypassed.
      if (!ALLOWED.has(key) || key === 'time' || key === 'level') continue;
      const cleaned = clean(value);
      if (cleaned !== undefined) entry[key] = cleaned;
    }
    sink(JSON.stringify(entry));
  };
  return { info: (fields) => write('info', fields), error: (fields) => write('error', fields) };
}

/** The type and code of an error, safe to log. */
export function errorFields(error: unknown): Pick<LogFields, 'errorType' | 'errorCode'> {
  const type = error instanceof Error ? error.constructor.name : typeof error;
  const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code: unknown }).code : undefined;
  return {
    errorType: /^[A-Za-z0-9_]+$/.test(type) ? type : 'Unknown',
    ...(typeof code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(code) ? { errorCode: code } : {}),
  };
}
