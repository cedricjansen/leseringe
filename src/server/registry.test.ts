import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from './core/app.ts';
import { loadConfig } from './core/config.ts';
import { MODULE_NAME } from './core/module.ts';
import { registry } from './registry.ts';

const root = resolve(import.meta.dirname, '..', '..');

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
});

describe('NFR-CFG-005: core modules', () => {
  it('marks the system module as core', () => {
    expect(registry.find((m) => m.name === 'system')?.core).toBe(true);
  });
});

describe('system module', () => {
  it('NFR-REL-001: reports health and the version', async () => {
    const config = loadConfig(join(root, 'config', 'app.yaml'), registry);
    const app = await buildApp({ config, registry, version: '1.2.3-abcdef0' });
    expect((await app.inject({ method: 'GET', url: '/api/system/health' })).json()).toEqual({ status: 'ok' });
    expect((await app.inject({ method: 'GET', url: '/api/system/info' })).json()).toEqual({
      version: '1.2.3-abcdef0',
      modules: ['system'],
    });
    await app.close();
  });
});
