import { join, resolve } from 'node:path';
import { buildApp } from './core/app.ts';
import { ConfigError, loadConfig } from './core/config.ts';
import { createLogger } from './core/log.ts';
import { databaseAuditSink } from './modules/audit/index.ts';
import { createPool } from './core/db/pool.ts';
import { readVersion } from './core/version.ts';
import { registry } from './registry.ts';

const root = resolve(import.meta.dirname, '..', '..');
const log = createLogger();

function port(): number {
  const value = Number(process.env['PORT'] ?? '3000');
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error('PORT must be a whole number from 1 to 65535.');
    process.exit(1);
  }
  return value;
}

try {
  const config = loadConfig(process.env['APP_CONFIG'] ?? join(root, 'config', 'app.yaml'), registry);
  const version = readVersion(root);
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new ConfigError('Set DATABASE_URL to the PostgreSQL connection string.');
  const db = createPool(databaseUrl);
  const app = await buildApp({ config, registry, version, db, audit: databaseAuditSink(db), logger: log, webRoot: join(root, 'dist', 'web') });
  app.addHook('onClose', async () => {
    await db.end();
  });
  const listenPort = port();
  await app.listen({ host: process.env['HOST'] ?? '127.0.0.1', port: listenPort });
  log.info({ event: 'start', version, port: listenPort });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app.close().then(() => process.exit(0));
    });
  }
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
