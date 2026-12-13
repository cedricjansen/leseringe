import { afterEach, describe, expect, it } from 'vitest';
import type { AuditEvent } from './audit.ts';
import { buildApp } from './app.ts';
import { parseConfig } from './config.ts';
import { z } from 'zod';
import { sameOrigin, testOptions } from '../../../tests/app-options.ts';
import { createLogger, LOG_FIELDS } from './log.ts';
import { defineModule, type Registry } from './module.ts';

const ID = '3f1c2a4e-9b7d-4c5e-8a1f-2b3c4d5e6f70';

const registry: Registry = [
  defineModule({
    name: 'notes',
    routes(scope) {
      scope.get('/:id', { config: { permission: 'public', audit: { action: 'notes.read', target: 'id' } }, schema: { params: z.strictObject({ id: z.string() }) } }, async (request, reply) => {
        const { id } = request.params as { id: string };
        if (id === 'forbidden') return reply.code(403).send({ error: 'forbidden' });
        return { id };
      });
      scope.post('/', { config: { permission: 'public', audit: { action: 'notes.create' } }, schema: { body: z.strictObject({}) } }, async () => ({ ok: true }));
      scope.get('/boom/now', { config: { permission: 'public', audit: { action: 'notes.boom' } } }, async () => {
        throw new Error('secret detail: anna@example.com');
      });
      scope.get('/plain/ok', { config: { permission: 'public', audit: false } }, async () => ({ ok: true }));
    },
  }),
];

let lines: string[] = [];
let events: AuditEvent[] = [];

async function app(audit = { record: async (e: AuditEvent) => void events.push(e) }) {
  return buildApp({
    config: parseConfig('modules:\n  notes: { enabled: true }\n', registry),
    registry,
    version: '0.0.0-0000000',
    ...testOptions(),
    audit,
    logger: createLogger((line) => lines.push(line)),
  });
}

const entries = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

afterEach(() => {
  lines = [];
  events = [];
});

describe('NFR-LOG-001: every request is logged to stdout as one structured line', () => {
  it('has time, request ID, method, route pattern, status and duration', async () => {
    const server = await app();
    const response = await server.inject({ method: 'GET', url: `/api/notes/${ID}?q=private` });
    await server.close();
    const requests = entries().filter((e) => e['event'] === 'request');
    expect(requests).toHaveLength(1);
    // The unknown query parameter is refused (NFR-SEC-002), and it is not logged either.
    expect(requests[0]).toMatchObject({ method: 'GET', route: '/api/notes/:id', status: 400, reqId: response.headers['x-request-id'] });
    expect(lines.join('\n')).not.toContain('private');
    expect(requests[0]?.['time']).toEqual(expect.any(String));
    expect(requests[0]?.['ms']).toEqual(expect.any(Number));
    expect(lines.join('\n')).not.toContain(ID);
  });

  it('logs unknown addresses without the address', async () => {
    const server = await app();
    await server.inject({ method: 'GET', url: '/api/nothing/anna@example.com' });
    await server.close();
    expect(entries()).toEqual([expect.objectContaining({ event: 'request', route: null, status: 404 })]);
    expect(lines.join('\n')).not.toContain('anna');
  });

  it('makes its own random request ID and ignores one sent by the client', async () => {
    const server = await app();
    const a = await server.inject({ method: 'GET', url: '/api/notes/plain/ok', headers: { 'x-request-id': 'forged\nline' } });
    const b = await server.inject({ method: 'GET', url: '/api/notes/plain/ok' });
    await server.close();
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
    expect(lines.join('\n')).not.toContain('forged');
  });
});

describe('NFR-LOG-002 / NFR-LOG-004: logs hold no secrets and no personal data', () => {
  it('never writes bodies, query strings, headers, cookies or addresses', async () => {
    const [password, code, token, email, name, ip, title, review, emoji] = [
      'hunter2-password', '123456-code', 'tok_SECRET', 'anna@example.com', 'Anna Example', '203.0.113.7', 'The Hobbit', 'Great review', '📚',
    ] as const;
    const probes = [password, code, token, email, name, ip, title, review, emoji];
    const server = await app();
    await server.inject({
      method: 'POST',
      url: `/api/notes/?token=${token}&email=${encodeURIComponent(email)}`,
      headers: { authorization: `Bearer ${token}`, cookie: `session=${token}`, 'x-forwarded-for': ip, 'user-agent': name },
      payload: { password, code, name, title, review, emoji },
      remoteAddress: ip,
    });
    await server.inject({ method: 'GET', url: `/api/notes/${encodeURIComponent(email)}` });
    await server.close();
    const output = lines.join('\n');
    for (const probe of probes) expect(output).not.toContain(probe);
    for (const entry of entries()) {
      for (const key of Object.keys(entry)) expect(LOG_FIELDS as readonly string[]).toContain(key);
    }
  });

  it('logs an error by type only, and answers without details', async () => {
    const server = await app();
    const response = await server.inject({ method: 'GET', url: '/api/notes/boom/now' });
    await server.close();
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'internal' });
    expect(entries()).toContainEqual(expect.objectContaining({ event: 'error', errorType: 'Error', route: '/api/notes/boom/now' }));
    expect(lines.join('\n')).not.toMatch(/secret detail|anna/);
  });
});

describe('NFR-SEC-012: requests cannot forge log lines', () => {
  it('writes exactly one line per request whatever the address contains', async () => {
    const server = await app();
    await server.inject({ method: 'GET', url: '/api/notes/%0A%7B%22event%22%3A%22forged%22%7D' });
    await server.inject({ method: 'GET', url: '/api/notes/x%0D%0Ay' });
    await server.close();
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).not.toMatch(/[\r\n]/);
    expect(lines.join('')).not.toContain('forged');
  });
});

describe('NFR-CORE-AUDIT: every route declares its audit event, and it is written', () => {
  it('refuses to start with an API route that declares nothing', async () => {
    const broken: Registry = [defineModule({ name: 'bad', routes: (scope) => void scope.get('/x', { config: { permission: 'public' } }, async () => ({})) })];
    await expect(
      buildApp({
        config: parseConfig('modules:\n  bad: { enabled: true }\n', broken),
        registry: broken,
        version: '0.0.0-0000000',
        ...testOptions(),
      }),
    ).rejects.toThrow(/GET \/api\/bad\/x must declare config\.audit/);
  });

  it('refuses an invalid action name', async () => {
    const broken: Registry = [defineModule({ name: 'bad', routes: (scope) => void scope.get('/x', { config: { permission: 'public', audit: { action: 'Read Stuff' } } }, async () => ({})) })];
    await expect(
      buildApp({
        config: parseConfig('modules:\n  bad: { enabled: true }\n', broken),
        registry: broken,
        version: '0.0.0-0000000',
        ...testOptions(),
      }),
    ).rejects.toThrow(/invalid audit action/);
  });

  it('records allowed, denied and failed actions with the target and request ID', async () => {
    const server = await app();
    const ok = await server.inject({ method: 'GET', url: `/api/notes/${ID.toUpperCase()}` });
    const denied = await server.inject({ method: 'GET', url: '/api/notes/forbidden' });
    const failed = await server.inject({ method: 'GET', url: '/api/notes/boom/now' });
    await server.inject({ method: 'GET', url: '/api/notes/plain/ok' });
    await server.close();
    expect(events).toEqual([
      { actorId: null, action: 'notes.read', targetId: ID, result: 'allowed', requestId: ok.headers['x-request-id'] },
      { actorId: null, action: 'notes.read', targetId: null, result: 'denied', requestId: denied.headers['x-request-id'] },
      { actorId: null, action: 'notes.boom', targetId: null, result: 'failed', requestId: failed.headers['x-request-id'] },
    ]);
  });

  it('logs a failed audit write without stopping the response', async () => {
    const server = await app({
      record: async () => {
        throw Object.assign(new Error('db down'), { code: 'ECONNREFUSED' });
      },
    });
    const response = await server.inject({ method: 'POST', url: '/api/notes/', headers: sameOrigin, payload: {} });
    await server.close();
    expect(response.statusCode).toBe(200);
    expect(entries()).toContainEqual(expect.objectContaining({ event: 'audit_error', errorCode: 'ECONNREFUSED' }));
  });
});
