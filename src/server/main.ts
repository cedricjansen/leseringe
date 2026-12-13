import { join, resolve } from 'node:path';
import { buildApp } from './core/app.ts';
import { ConfigError, loadConfig } from './core/config.ts';
import { createLogger } from './core/log.ts';
import { databaseAuditSink } from './modules/audit/index.ts';
import { appRolesOf } from './modules/auth/index.ts';
import { findMembership } from './modules/groups/index.ts';
import type { AccessResolver } from './core/security/permissions.ts';
import type { Pool } from './core/db/pool.ts';
import { createPool } from './core/db/pool.ts';
import { readVersion } from './core/version.ts';
import { registry } from './registry.ts';

const root = resolve(import.meta.dirname, '..', '..');
const log = createLogger();

/** Roles come from the auth module (app roles) and the groups module (active memberships). */
function accessResolver(db: Pool): AccessResolver {
  return {
    appRoles: (userId) => appRolesOf(db, userId),
    groupRole: async (userId, groupId) => {
      const membership = await findMembership(db, groupId, userId);
      return membership?.state === 'active' ? membership.role : null;
    },
  };
}

function port(): number {
  const value = Number(process.env['PORT'] ?? '3000');
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error('PORT must be a whole number from 1 to 65535.');
    process.exit(1);
  }
  return value;
}

try {
  const environment = process.env['APP_ENV'];
  if (environment !== undefined && !/^[a-z]{2,20}$/.test(environment)) throw new ConfigError('APP_ENV must be a lower-case name such as staging.');
  const config = loadConfig(
    process.env['APP_CONFIG'] ?? join(root, 'config', 'app.yaml'),
    registry,
    environment ? join(root, 'config', `app.${environment}.yaml`) : undefined,
  );
  const version = readVersion(root);
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) throw new ConfigError('Set DATABASE_URL to the PostgreSQL connection string.');
  const db = createPool(databaseUrl);
  const proxies = Number(process.env['TRUSTED_PROXIES'] ?? '0');
  if (!Number.isInteger(proxies) || proxies < 0 || proxies > 5) throw new ConfigError('TRUSTED_PROXIES must be a whole number from 0 to 5.');
  const app = await buildApp({
    config,
    registry,
    version,
    db,
    audit: databaseAuditSink(db),
    access: accessResolver(db),
    logger: log,
    trustedProxies: proxies,
    webRoot: join(root, 'dist', 'web'),
  });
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
