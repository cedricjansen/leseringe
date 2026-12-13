import { readFileSync } from 'node:fs';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { MODULE_NAME, type Registry } from './module.ts';

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export interface ModuleConfig {
  readonly enabled: boolean;
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface AppConfig {
  /** One entry per registered module, in registry order. */
  readonly modules: Readonly<Record<string, ModuleConfig>>;
}

function formatIssues(source: string, error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const where = issue.path.length > 0 ? issue.path.join('.') : '(top level)';
    return `  - ${where}: ${issue.message}`;
  });
  return `Invalid configuration in ${source}:\n${lines.join('\n')}`;
}

/**
 * Validates parsed configuration against the registry (NFR-CFG-002, NFR-CFG-003, NFR-CFG-005).
 * Only names from the registry are accepted; nothing in the file can load code.
 */
export function validateConfig(raw: unknown, registry: Registry, source = 'configuration'): AppConfig {
  const known = registry.map((m) => m.name);
  for (const m of registry) {
    if (!MODULE_NAME.test(m.name)) throw new Error(`Registry has an invalid module name "${m.name}".`);
  }

  const entries: Record<string, z.ZodType> = {};
  for (const m of registry) {
    const settingsShape = m.settings?.shape ?? {};
    entries[m.name] = z.strictObject({ enabled: z.boolean(), ...settingsShape }).optional();
  }
  const schema = z.strictObject({ modules: z.strictObject(entries).optional() });

  const input = raw ?? {};
  if (typeof input === 'object' && input !== null && 'modules' in input) {
    const modules = (input as { modules: unknown }).modules;
    if (typeof modules === 'object' && modules !== null && !Array.isArray(modules)) {
      const unknown = Object.keys(modules).filter((name) => !known.includes(name));
      if (unknown.length > 0) {
        throw new ConfigError(
          `Invalid configuration in ${source}: unknown module ${unknown.map((n) => `"${n}"`).join(', ')}. ` +
            `Known modules: ${known.join(', ')}.`,
        );
      }
    }
  }

  const result = schema.safeParse(input);
  if (!result.success) throw new ConfigError(formatIssues(source, result.error));

  const parsed = (result.data.modules ?? {}) as Record<string, ({ enabled: boolean } & Record<string, unknown>) | undefined>;
  const modules: Record<string, ModuleConfig> = {};
  const problems: string[] = [];
  for (const m of registry) {
    const entry = parsed[m.name];
    if (m.core && entry?.enabled === false) {
      problems.push(`module "${m.name}" is a core module and cannot be switched off`);
    }
    const enabled = m.core === true || entry?.enabled === true;
    const { enabled: _ignored, ...rest } = entry ?? { enabled: false };
    const settings = m.settings ? (m.settings.parse(rest) as Record<string, unknown>) : {};
    modules[m.name] = { enabled, settings };
  }
  for (const m of registry) {
    if (!modules[m.name]?.enabled) continue;
    for (const dep of m.dependsOn ?? []) {
      if (!known.includes(dep)) problems.push(`module "${m.name}" depends on unknown module "${dep}"`);
      else if (!modules[dep]?.enabled) problems.push(`module "${m.name}" needs module "${dep}", which is switched off`);
    }
  }
  if (problems.length > 0) {
    throw new ConfigError(`Invalid configuration in ${source}:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  return { modules };
}

/** Parses YAML text and validates it. Duplicate keys, unknown tags and other warnings are errors. */
export function parseConfig(text: string, registry: Registry, source = 'configuration'): AppConfig {
  const doc = parseDocument(text, { uniqueKeys: true, prettyErrors: true, logLevel: 'silent' });
  const problems = [...doc.errors, ...doc.warnings];
  if (problems.length > 0) {
    throw new ConfigError(`Cannot read ${source} as YAML: ${problems.map((p) => p.message).join('; ')}`);
  }
  return validateConfig(doc.toJS(), registry, source);
}

/** Loads the global configuration file once at start (NFR-CFG-001). */
export function loadConfig(path: string, registry: Registry): AppConfig {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new ConfigError(`Cannot read configuration file ${path}.`);
  }
  return parseConfig(text, registry, path);
}

export function enabledModuleNames(config: AppConfig): string[] {
  return Object.entries(config.modules)
    .filter(([, m]) => m.enabled)
    .map(([name]) => name);
}
