import pgpass from 'pgpass';

export interface ConnectionConfig {
  readonly connectionString?: string;
  readonly host?: string;
  readonly port?: number;
  readonly database?: string;
  readonly user?: string;
  readonly password?: () => Promise<string>;
}

/**
 * Connection settings for a database URL. When the URL has no password, it is read from the
 * PostgreSQL password file (~/.pgpass, or PGPASSFILE), as Uberspace provides it. So no database
 * password is ever in the app's settings, and changing it only needs that file updated.
 * The URL is passed as parts: the driver would otherwise let the URL's missing password win.
 */
export function connectionConfig(connectionString: string): ConnectionConfig {
  const url = new URL(connectionString);
  if (url.password) return { connectionString };
  const host = url.hostname || 'localhost';
  const port = Number(url.port || '5432');
  const database = decodeURIComponent(url.pathname.slice(1));
  const user = decodeURIComponent(url.username);
  return {
    host,
    port,
    database,
    user,
    password: () =>
      new Promise((resolve) => {
        pgpass({ host, port, database, user }, (password) => resolve(password ?? ''));
      }),
  };
}
