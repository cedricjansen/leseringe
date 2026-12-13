import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ConfigError, enabledModuleNames, loadConfig, parseConfig } from './config.ts';
import { defineModule, type Registry } from './module.ts';

const registry: Registry = [
  defineModule({ name: 'system', core: true }),
  defineModule({ name: 'books' }),
  defineModule({ name: 'map', dependsOn: ['books'] }),
  defineModule({ name: 'photos', settings: z.object({ maxSizeMb: z.number().int().min(1).max(20).default(5) }) }),
];

function expectConfigError(yaml: string, message: RegExp): void {
  expect(() => parseConfig(yaml, registry, 'app.yaml')).toThrow(ConfigError);
  expect(() => parseConfig(yaml, registry, 'app.yaml')).toThrow(message);
}

describe('NFR-CFG-001: one YAML file switches modules on and off', () => {
  it('enables listed modules and leaves unlisted ones off', () => {
    const config = parseConfig('modules:\n  books: { enabled: true }\n  photos: { enabled: false }\n', registry);
    expect(enabledModuleNames(config)).toEqual(['system', 'books']);
  });

  it('applies module settings and their defaults', () => {
    expect(parseConfig('modules:\n  photos: { enabled: true, maxSizeMb: 8 }\n', registry).modules['photos']).toEqual({
      enabled: true,
      settings: { maxSizeMb: 8 },
    });
    expect(parseConfig('modules:\n  photos: { enabled: true }\n', registry).modules['photos']?.settings).toEqual({
      maxSizeMb: 5,
    });
  });

  it('treats an empty file as "only core modules"', () => {
    expect(enabledModuleNames(parseConfig('', registry))).toEqual(['system']);
  });

  it('loads the file from disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-config-'));
    const file = join(dir, 'app.yaml');
    writeFileSync(file, 'modules:\n  books: { enabled: true }\n');
    expect(enabledModuleNames(loadConfig(file, registry))).toEqual(['system', 'books']);
  });

  it('stops with a clear message when the file is missing', () => {
    expect(() => loadConfig(join(tmpdir(), 'does-not-exist.yaml'), registry)).toThrow(/Cannot read configuration file/);
  });
});

describe('NFR-CFG-002: the configuration is validated at start', () => {
  it('refuses an unknown top-level key', () => {
    expectConfigError('modules: {}\nlogging: verbose\n', /Unrecognized key.*logging/);
  });

  it('refuses an unknown key inside a module', () => {
    expectConfigError('modules:\n  books: { enabled: true, colour: red }\n', /modules\.books.*Unrecognized key.*colour/);
  });

  it('refuses an unknown module and names the known ones', () => {
    expectConfigError('modules:\n  chat: { enabled: true }\n', /unknown module "chat".*Known modules: system, books, map, photos/);
  });

  it('refuses a wrong type', () => {
    expectConfigError('modules:\n  books: { enabled: "yes" }\n', /modules\.books\.enabled/);
    expectConfigError('modules:\n  photos: { enabled: true, maxSizeMb: "big" }\n', /modules\.photos\.maxSizeMb/);
    expectConfigError('modules: [books]\n', /modules/);
  });

  it('refuses a module without "enabled"', () => {
    expectConfigError('modules:\n  books: {}\n', /modules\.books\.enabled/);
  });

  it('refuses a missing dependency', () => {
    expectConfigError('modules:\n  map: { enabled: true }\n', /"map" needs module "books", which is switched off/);
  });

  it('refuses broken YAML and duplicate keys', () => {
    expectConfigError('modules:\n  books: { enabled: true\n', /Cannot read app\.yaml as YAML/);
    expectConfigError('modules:\n  books: { enabled: true }\n  books: { enabled: false }\n', /Cannot read app\.yaml as YAML/);
  });
});

describe('NFR-CFG-003: only modules built into the app can be enabled', () => {
  it.each(['./modules/evil', '../../../etc/passwd', 'https://example.com/module.js', 'some-npm-package', 'C:\\evil.js'])(
    'refuses "%s" as a module name',
    (name) => {
      expectConfigError(`modules:\n  ${JSON.stringify(name)}: { enabled: true }\n`, /unknown module/);
    },
  );

  it('does not load YAML tags that create code or objects', () => {
    expectConfigError('modules: !!js/function "function () {}"\n', /Cannot read app\.yaml as YAML: .*Unresolved tag/);
  });
});

describe('NFR-CFG-005: configuration cannot weaken security', () => {
  it('refuses to switch off a core module', () => {
    expectConfigError('modules:\n  system: { enabled: false }\n', /"system" is a core module and cannot be switched off/);
  });

  it('keeps a core module on when it is not listed', () => {
    expect(parseConfig('modules: {}\n', registry).modules['system']?.enabled).toBe(true);
  });

  it.each(['security: { accessChecks: false }', 'validation: false', 'audit: { enabled: false }'])(
    'has no key to turn off checks: %s',
    (line) => {
      expectConfigError(`${line}\n`, /Unrecognized key/);
    },
  );
});

describe('NFR-CFG-001: environment overrides', () => {
  const base = 'modules:\n  photos: { enabled: true, maxSizeMb: 8 }\n';

  it('replace only the keys they name', () => {
    const config = parseConfig(base, registry, 'app.yaml', { text: 'modules:\n  photos: { maxSizeMb: 2 }\n', source: 'app.staging.yaml' });
    expect(config.modules['photos']).toEqual({ enabled: true, settings: { maxSizeMb: 2 } });
  });

  it('are validated like the base', () => {
    expect(() => parseConfig(base, registry, 'app.yaml', { text: 'modules:\n  nope: { enabled: true }\n', source: 'app.staging.yaml' })).toThrow(/unknown module "nope"/);
    expect(() => parseConfig(base, registry, 'app.yaml', { text: 'other: 1\n', source: 'app.staging.yaml' })).toThrow(/only "modules"/);
  });
});
