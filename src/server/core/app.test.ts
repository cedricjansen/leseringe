import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.ts';
import { parseConfig } from './config.ts';
import { testOptions } from '../../../tests/app-options.ts';
import { defineModule, type Registry } from './module.ts';

const runs: string[] = [];
const registry: Registry = [
  defineModule({
    name: 'system',
    core: true,
    routes(scope, ctx) {
      scope.get('/info', { config: { permission: 'public', audit: false } }, async () => ({ modules: ctx.app.enabledModules }));
    },
  }),
  defineModule({
    name: 'books',
    settings: z.object({ pageSize: z.number().default(20) }),
    routes(scope, ctx) {
      scope.get('/settings', { config: { permission: 'public', audit: false } }, async () => ctx.settings);
    },
    jobs: () => [{ name: 'tidy', intervalMs: 1000, run: async () => void runs.push('books.tidy') }],
  }),
];

async function appWith(yaml: string, webRoot?: string) {
  return buildApp({
    config: parseConfig(yaml, registry),
    registry,
    version: '0.0.0-0000000',
    ...testOptions(),
    ...(webRoot ? { webRoot } : {}),
  });
}

afterEach(() => {
  vi.useRealTimers();
  runs.length = 0;
});

describe('NFR-CFG-001: switching a module off removes its routes and jobs', () => {
  it('mounts an enabled module under /api/<name> with its settings', async () => {
    const app = await appWith('modules:\n  books: { enabled: true, pageSize: 50 }\n');
    const response = await app.inject({ method: 'GET', url: '/api/books/settings' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ pageSize: 50 });
    expect(app.jobNames).toEqual(['books.tidy']);
    await app.close();
  });

  it('has no routes and no jobs for a disabled module', async () => {
    const app = await appWith('modules:\n  books: { enabled: false }\n');
    const response = await app.inject({ method: 'GET', url: '/api/books/settings' });
    expect(response.statusCode).toBe(404);
    expect(app.jobNames).toEqual([]);
    expect((await app.inject({ method: 'GET', url: '/api/system/info' })).json()).toEqual({ modules: ['system'] });
    await app.close();
  });

  it('runs jobs on their interval and stops them when the app closes', async () => {
    vi.useFakeTimers();
    const app = await appWith('modules:\n  books: { enabled: true }\n');
    await vi.advanceTimersByTimeAsync(2500);
    expect(runs).toEqual(['books.tidy', 'books.tidy']);
    await app.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runs).toHaveLength(2);
  });
});

describe('NFR-ARCH-001: one service serves the API and the frontend', () => {
  function webRoot(): string {
    const dir = mkdtempSync(join(tmpdir(), 'or-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    return dir;
  }

  it('serves files and falls back to index.html for app addresses', async () => {
    const app = await appWith('', webRoot());
    expect((await app.inject({ method: 'GET', url: '/assets/app.js' })).statusCode).toBe(200);
    const page = await app.inject({ method: 'GET', url: '/board/2027' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>app</title>');
    await app.close();
  });

  it('answers unknown API addresses with JSON 404, never the page', async () => {
    const app = await appWith('', webRoot());
    for (const url of ['/api/nothing', '/api', '/api/books/settings?x=1']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: 'not_found' });
    }
    await app.close();
  });
});

describe('NFR-REL-004: open apps load a new release on next start', () => {
  it('never caches the page, and caches hashed build files for good', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(dir, 'assets', 'index-Ab12Cd34.js'), 'console.log(1)');
    writeFileSync(join(dir, 'manifest.webmanifest'), '{}');
    const app = await appWith('', dir);
    const header = async (url: string) => (await app.inject({ method: 'GET', url })).headers['cache-control'];
    expect(await header('/')).toBe('no-cache');
    expect(await header('/index.html')).toBe('no-cache');
    expect(await header('/me')).toBe('no-cache');
    expect(await header('/manifest.webmanifest')).toBe('no-cache');
    expect(await header('/assets/index-Ab12Cd34.js')).toBe('public, max-age=31536000, immutable');
    const manifest = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
    expect(manifest.headers['content-type']).toMatch(/^application\/manifest\+json/);
    await app.close();
  });
});

describe('NFR-LOG-005: jobs can run once at start', () => {
  it('runs a runOnStart job soon after start, then on its interval', async () => {
    vi.useFakeTimers();
    const started: string[] = [];
    const { startJobs } = await import('./jobs.ts');
    const scheduler = startJobs(
      [{ module: 'audit', name: 'retention', intervalMs: 60_000, runOnStart: true, run: async () => void started.push('run') }],
      () => undefined,
    );
    await vi.advanceTimersByTimeAsync(1500);
    expect(started).toEqual(['run']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started).toEqual(['run', 'run']);
    scheduler.stop();
  });
});
