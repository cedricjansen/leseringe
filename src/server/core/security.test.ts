import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { noAccess, sameOrigin, testIdentify, testOptions } from '../../../tests/app-options.ts';
import { buildApp, type BuildOptions } from './app.ts';
import type { AuditEvent } from './audit.ts';
import { parseConfig } from './config.ts';
import { defineModule, type Registry, type ServerModule } from './module.ts';
import { text } from './security/text.ts';
import { BINARY_BODY } from './security/schemas.ts';
import type { AccessResolver } from './security/permissions.ts';

const GROUP = '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const groupParams = z.strictObject({ groupId: z.string() });

const access: AccessResolver = {
  appRoles: async (user) => (user === 'app-admin' ? ['app_admin'] : []),
  groupRole: async (user, group) => (group !== GROUP ? null : user === 'g-admin' ? 'admin' : user === 'g-member' ? 'member' : null),
};

const demo = defineModule({
  name: 'demo',
  routes(scope) {
    scope.get('/public', { config: { permission: 'public', audit: false } }, async () => ({ ok: true }));
    scope.get('/me', { config: { permission: 'signedIn', audit: false } }, async () => ({ ok: true }));
    scope.get('/admin', { config: { permission: 'appAdmin', audit: { action: 'demo.admin' } } }, async () => ({ ok: true }));
    scope.get(
      '/groups/:groupId',
      { config: { permission: { group: 'member', param: 'groupId' }, audit: { action: 'demo.read', target: 'groupId' } }, schema: { params: groupParams } },
      async () => ({ ok: true }),
    );
    scope.post(
      '/groups/:groupId/rename',
      {
        config: { permission: { group: 'admin', param: 'groupId' }, audit: { action: 'demo.rename', target: 'groupId' } },
        schema: { params: groupParams, body: z.strictObject({ name: text(40) }) },
      },
      async (request) => ({ name: (request.body as { name: string }).name }),
    );
    scope.get(
      '/search',
      { config: { permission: 'public', audit: false }, schema: { querystring: z.strictObject({ q: z.string().max(10) }) } },
      async (request) => request.query,
    );
    scope.post(
      '/strict',
      { config: { permission: 'public', audit: false, rateLimit: { max: 2, timeWindow: 60_000 } }, schema: { body: z.strictObject({ n: z.number().int() }) } },
      async (request) => request.body,
    );
  },
});

let events: AuditEvent[] = [];
afterEach(() => {
  events = [];
});

async function appWith(extra: Partial<BuildOptions> = {}, registry: Registry = [demo]) {
  const names = registry.map((m) => `  ${m.name}: { enabled: true }`).join('\n');
  return buildApp({
    ...testOptions(),
    config: parseConfig(`modules:\n${names}\n`, registry),
    registry,
    version: '0.0.0-0000000',
    access,
    identify: testIdentify,
    audit: { record: async (e) => void events.push(e) },
    ...extra,
  });
}

const as = (user?: string) => (user ? { 'x-test-user': user } : {});

describe('NFR-CORE-SEC: a route without a declared permission is refused', () => {
  const broken = (route: ServerModule['routes']): Registry => [defineModule({ name: 'bad', ...(route ? { routes: route } : {}) })];

  it('refuses to start with an API route that declares no permission', async () => {
    await expect(appWith({}, broken((s) => void s.get('/x', { config: { audit: false } }, async () => ({}))))).rejects.toThrow(
      /GET \/api\/bad\/x must declare config\.permission/,
    );
  });

  it('refuses unknown permissions', async () => {
    await expect(
      appWith({}, broken((s) => void s.get('/x', { config: { permission: 'everyone' as never, audit: false } }, async () => ({})))),
    ).rejects.toThrow(/must declare config\.permission/);
  });
});

describe('FR-RBAC-001: every kind of route has an allowed and a denied role', () => {
  const cases: [string, string, string | undefined, number][] = [
    ['public, anyone', '/api/demo/public', undefined, 200],
    ['signed in, allowed', '/api/demo/me', 'g-member', 200],
    ['signed in, denied', '/api/demo/me', undefined, 401],
    ['app admin, allowed', '/api/demo/admin', 'app-admin', 200],
    ['app admin, denied', '/api/demo/admin', 'g-admin', 403],
    ['group member, allowed', `/api/demo/groups/${GROUP}`, 'g-member', 200],
    ['group member, denied', `/api/demo/groups/${GROUP}`, 'stranger', 404],
  ];
  it.each(cases)('%s', async (_name, url, user, status) => {
    const app = await appWith();
    expect((await app.inject({ method: 'GET', url, headers: as(user) })).statusCode).toBe(status);
    await app.close();
  });

  it('group admin: admins may, members get "forbidden", others "not found"', async () => {
    const app = await appWith();
    const rename = (user: string) =>
      app.inject({ method: 'POST', url: `/api/demo/groups/${GROUP}/rename`, headers: { ...sameOrigin, ...as(user) }, payload: { name: 'New' } });
    expect((await rename('g-admin')).json()).toEqual({ name: 'New' });
    expect((await rename('g-member')).statusCode).toBe(403);
    expect((await rename('stranger')).statusCode).toBe(404);
    await app.close();
  });

  it('records every refusal as a denied audit event, also on routes that record nothing else', async () => {
    const app = await appWith();
    const me = await app.inject({ method: 'GET', url: '/api/demo/me' });
    const read = await app.inject({ method: 'GET', url: `/api/demo/groups/${GROUP}`, headers: as('stranger') });
    await app.close();
    expect(events).toEqual([
      { actorId: null, action: 'access.denied', targetId: null, result: 'denied', requestId: me.headers['x-request-id'] },
      { actorId: 'stranger', action: 'demo.read', targetId: GROUP, result: 'denied', requestId: read.headers['x-request-id'] },
    ]);
  });
});

describe('NFR-SEC-006: guessing an ID reveals nothing', () => {
  it('answers non-members exactly as for a group that does not exist', async () => {
    const app = await appWith();
    const urls = [`/api/demo/groups/${GROUP}`, '/api/demo/groups/00000000-0000-4000-8000-000000000000', '/api/demo/groups/not-an-id'];
    const bodies = await Promise.all(urls.map(async (url) => (await app.inject({ method: 'GET', url, headers: as('stranger') })).body));
    await app.close();
    expect(new Set(bodies)).toEqual(new Set(['{"error":"not_found"}']));
  });

  it('checks access before input, so a refused request learns nothing from validation', async () => {
    const app = await appWith();
    const response = await app.inject({
      method: 'POST',
      url: `/api/demo/groups/${GROUP}/rename`,
      headers: { ...sameOrigin, ...as('stranger') },
      payload: { wrong: true },
    });
    await app.close();
    expect(response.statusCode).toBe(404);
  });
});

describe('NFR-SEC-002: every input is validated against a schema; anything else is refused', () => {
  it('refuses unknown fields, unknown query parameters and wrong types, naming fields but not values', async () => {
    const app = await appWith();
    const post = (payload: unknown) =>
      app.inject({ method: 'POST', url: `/api/demo/groups/${GROUP}/rename`, headers: { ...sameOrigin, ...as('g-admin') }, payload: payload as object });
    const extra = await post({ name: 'ok', isAdmin: true });
    expect(extra.statusCode).toBe(400);
    expect(extra.json()).toMatchObject({ error: 'invalid_input' });
    expect((await post({ name: 42 })).json()).toEqual({ error: 'invalid_input', fields: ['name'] });
    expect((await post({ name: 'x'.repeat(41) })).statusCode).toBe(400);
    expect((await post({})).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/demo/public?debug=1' })).json()).toEqual({ error: 'invalid_input', fields: [] });
    expect((await app.inject({ method: 'GET', url: '/api/demo/search?q=ok&admin=1' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/demo/search?q=far-too-long-query' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/demo/search?q=ok' })).json()).toEqual({ q: 'ok' });
    const secret = await post({ name: 'secret-value-'.repeat(5) });
    expect(secret.body).not.toContain('secret-value');
    await app.close();
  });

  it('cleans text before using it (NFR-SEC-003)', async () => {
    const app = await appWith();
    const response = await app.inject({
      method: 'POST',
      url: `/api/demo/groups/${GROUP}/rename`,
      headers: { ...sameOrigin, ...as('g-admin') },
      payload: { name: `  Fam\u{202E}ily\u{0000} ` },
    });
    await app.close();
    expect(response.json()).toEqual({ name: 'Family' });
  });

  it('refuses bodies of other types and oversized bodies', async () => {
    const app = await appWith();
    const form = await app.inject({ method: 'POST', url: '/api/demo/strict', headers: { ...sameOrigin, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'n=1' });
    expect(form.statusCode).toBe(415);
    const big = await app.inject({ method: 'POST', url: '/api/demo/strict', headers: sameOrigin, payload: { n: 1, pad: 'x'.repeat(200_000) } });
    expect(big.statusCode).toBe(413);
    await app.close();
  });

  it('refuses to start with routes that lack schemas or accept unknown fields', async () => {
    const one = (route: ServerModule['routes']): Registry => [defineModule({ name: 'bad', ...(route ? { routes: route } : {}) })];
    const p = { permission: 'public', audit: false } as const;
    await expect(appWith({}, one((s) => void s.get('/:id', { config: p }, async () => ({}))))).rejects.toThrow(/no params schema/);
    await expect(appWith({}, one((s) => void s.post('/x', { config: p }, async () => ({}))))).rejects.toThrow(/must declare a body schema/);
    await expect(
      appWith({}, one((s) => void s.post('/x', { config: p, schema: { body: z.object({ a: z.string() }) } }, async () => ({})))),
    ).rejects.toThrow(/must be z\.strictObject/);
    // A file's bytes only with the one named binary schema, not any other loose schema.
    await expect(appWith({}, one((s) => void s.post('/x', { config: p, schema: { body: z.instanceof(Buffer) } }, async () => ({}))))).rejects.toThrow(
      /must be z\.strictObject/,
    );
    const binary = await appWith({}, one((s) => void s.post('/x', { config: p, schema: { body: BINARY_BODY } }, async () => ({}))));
    await binary.close();
  });
});

describe('NFR-SEC-008: cross-site request forgery is refused', () => {
  it('refuses changes without Origin or from another site, and records them', async () => {
    const app = await appWith();
    const url = '/api/demo/strict';
    expect((await app.inject({ method: 'POST', url, payload: { n: 1 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url, headers: { origin: 'https://evil.example' }, payload: { n: 1 } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url, headers: sameOrigin, payload: { n: 1 } })).statusCode).toBe(200);
    await app.close();
    expect(events.filter((e) => e.action === 'access.denied' && e.result === 'denied')).toHaveLength(2);
  });
});

describe('NFR-SEC-009: security headers and content security policy', () => {
  it('sends a strict policy and HSTS on API answers and on the app', async () => {
    const web = mkdtempSync(join(tmpdir(), 'or-web-'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><title>app</title>');
    const app = await appWith({ webRoot: web });
    for (const url of ['/api/demo/public', '/', '/some/screen']) {
      const headers = (await app.inject({ method: 'GET', url })).headers;
      const csp = String(headers['content-security-policy']);
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
      expect(headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['x-powered-by']).toBeUndefined();
    }
    await app.close();
  });
});

describe('NFR-SEC-018: no cross-origin access', () => {
  it('sends no CORS headers, to simple requests or preflights', async () => {
    const app = await appWith();
    const simple = await app.inject({ method: 'GET', url: '/api/demo/public', headers: { origin: 'https://evil.example' } });
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/demo/strict',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    await app.close();
    for (const response of [simple, preflight]) {
      expect(Object.keys(response.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
    expect(preflight.statusCode).toBe(404);
  });
});

describe('rate limits', () => {
  it('limits all routes per address', async () => {
    const app = await appWith({ rateLimitPerMinute: 3 });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await app.inject({ method: 'GET', url: '/api/demo/public' })).statusCode);
    await app.close();
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('allows stricter limits per route', async () => {
    const app = await appWith();
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await app.inject({ method: 'POST', url: '/api/demo/strict', headers: sameOrigin, payload: { n: i } })).statusCode);
    await app.close();
    expect(statuses).toEqual([200, 200, 429]);
  });

  it('ignores a faked X-Forwarded-For unless a proxy is trusted', async () => {
    const send = async (app: Awaited<ReturnType<typeof appWith>>, ip: string) =>
      (await app.inject({ method: 'GET', url: '/api/demo/public', headers: { 'x-forwarded-for': ip } })).statusCode;
    const direct = await appWith({ rateLimitPerMinute: 1 });
    expect([await send(direct, '198.51.100.1'), await send(direct, '198.51.100.2')]).toEqual([200, 429]);
    await direct.close();
    const proxied = await appWith({ rateLimitPerMinute: 1, trustedProxies: 1 });
    expect([await send(proxied, '198.51.100.1'), await send(proxied, '198.51.100.2')]).toEqual([200, 200]);
    // Only the entry added by the trusted proxy counts, not one the client wrote in front of it.
    expect(await send(proxied, '203.0.113.9, 198.51.100.2')).toBe(429);
    await proxied.close();
  });
});

describe('the app as configured', () => {
  it('starts with the real resolver interface and denies by default', async () => {
    const app = await appWith({ access: noAccess });
    expect((await app.inject({ method: 'GET', url: '/api/demo/admin', headers: as('anyone') })).statusCode).toBe(403);
    await app.close();
  });
});
