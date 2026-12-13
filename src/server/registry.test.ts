import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../../tests/db.ts';
import { buildApp } from './core/app.ts';
import { loadConfig } from './core/config.ts';
import { createPool } from './core/db/pool.ts';
import { createLogger } from './core/log.ts';
import { noAccess } from '../../tests/app-options.ts';
import { databaseAuditSink, eventsForRequest } from './modules/audit/index.ts';
import { MODULE_NAME } from './core/module.ts';
import { registry } from './registry.ts';

const root = resolve(import.meta.dirname, '..', '..');
const quiet = { logger: createLogger(() => undefined), access: noAccess };

describe('NFR-CFG-003: the registry in code lists every module', () => {
  it('has unique, valid names, each with its own folder', () => {
    const names = registry.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(MODULE_NAME);
      expect(existsSync(join(import.meta.dirname, 'modules', name, 'index.ts'))).toBe(true);
    }
  });

  it('accepts the committed config/app.yaml', () => {
    expect(() => loadConfig(join(root, 'config', 'app.yaml'), registry)).not.toThrow();
  });

  it.each(['production', 'staging', 'development', 'test'])('accepts the overrides for %s', (environment) => {
    expect(() => loadConfig(join(root, 'config', 'app.yaml'), registry, join(root, 'config', `app.${environment}.yaml`))).not.toThrow();
  });

  it('keeps sign-up without invitation off in production, with secure cookies and real mail', () => {
    const production = loadConfig(join(root, 'config', 'app.yaml'), registry, join(root, 'config', 'app.production.yaml'));
    expect(production.modules['auth']?.settings).toMatchObject({
      signUp: false,
      secureCookies: true,
      baseUrl: 'https://leseringe.de',
      limits: { codeRequests: 5, attempts: 10 },
    });
    expect(production.modules['mail']?.settings).toMatchObject({ transport: 'sendmail', from: 'Leseringe <noreply@leseringe.de>', appName: 'Leseringe' });
    const staging = loadConfig(join(root, 'config', 'app.yaml'), registry, join(root, 'config', 'app.staging.yaml'));
    expect(staging.modules['auth']?.settings).toMatchObject({ secureCookies: true, baseUrl: 'https://staging.leseringe.de', limits: { codeRequests: 5, attempts: 10 } });
    expect(staging.modules['mail']?.settings).toMatchObject({ transport: 'sendmail' });
  });
});

describe('NFR-CFG-005: core modules', () => {
  it.each(['system', 'audit', 'auth', 'groups'])('marks %s as core', (name) => {
    expect(registry.find((m) => m.name === name)?.core).toBe(true);
  });
});

describe('system module', () => {
  let database: Awaited<ReturnType<typeof testDatabase>>;
  beforeAll(async () => {
    database = await testDatabase();
  });
  afterAll(async () => {
    await database.drop();
  });

  it('NFR-REL-001: reports health and the version', async () => {
    const config = loadConfig(join(root, 'config', 'app.yaml'), registry);
    const app = await buildApp({ ...quiet, config, registry, version: '1.2.3-abcdef0', db: database.pool, audit: databaseAuditSink(database.pool) });
    const health = await app.inject({ method: 'GET', url: '/api/system/health' });
    expect(health.json()).toEqual({ status: 'ok' });
    const info = await app.inject({ method: 'GET', url: '/api/system/info' });
    expect(info.json()).toEqual({ version: '1.2.3-abcdef0', modules: ['system', 'audit', 'mail', 'auth', 'groups'] });
    await app.close();
    // NFR-CORE-AUDIT: neither reads protected data nor changes anything, so no audit event.
    for (const response of [health, info]) {
      expect(await eventsForRequest(database.pool, response.headers['x-request-id'] as string)).toEqual([]);
    }
  });

  it('reports unhealthy when the database does not answer', async () => {
    const config = loadConfig(join(root, 'config', 'app.yaml'), registry);
    const db = createPool('postgres://unused@127.0.0.1:1/none');
    const app = await buildApp({ ...quiet, config, registry, version: '1.2.3-abcdef0', db, audit: databaseAuditSink(db) });
    const response = await app.inject({ method: 'GET', url: '/api/system/health' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    await app.close();
    await db.end();
  });
});

describe('NFR-CORE-AUDIT: every route of the app declares its audit behaviour', () => {
  it('starts with all modules, so no route is missing a declaration', async () => {
    const config = loadConfig(join(root, 'config', 'app.yaml'), registry);
    const db = createPool('postgres://unused@127.0.0.1:1/none');
    const app = await buildApp({ ...quiet, config, registry, version: '1.2.3-abcdef0', db, audit: { record: async () => undefined } });
    await app.ready();
    await app.close();
    await db.end();
  });
});

describe('NFR-LOG-005: the audit module removes old events daily', () => {
  it('has a daily retention job that also runs at start', async () => {
    const audit = registry.find((m) => m.name === 'audit');
    const jobs = audit?.jobs?.({ settings: {}, db: createPool('postgres://unused@127.0.0.1:1/none'), app: { version: 'x', enabledModules: [] } } as never) ?? [];
    expect(jobs).toEqual([expect.objectContaining({ name: 'retention', intervalMs: 86_400_000, runOnStart: true })]);
  });
});
