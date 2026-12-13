import pgpass from 'pgpass';

/**
 * Connection settings for a database URL. When the URL has no password, it is read from the
 * PostgreSQL password file (~/.pgpass, or PGPASSFILE), as Uberspace provides it. So no database
 * password is ever in the app's settings, and changing it only needs that file updated.
 */
export function connectionConfig(connectionString: string): { connectionString: string; password?: () => Promise<string> } {
  const url = new URL(connectionString);
  if (url.password) return { connectionString };
  const info = {
    host: url.hostname || 'localhost',
    port: url.port || '5432',
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
  };
  return {
    connectionString,
    password: () =>
      new Promise((resolve) => {
        pgpass(info, (password) => resolve(password ?? ''));
      }),
  };
}
