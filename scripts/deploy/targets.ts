import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

export const root = resolve(import.meta.dirname, '..', '..');

const target = z.strictObject({
  domain: z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
  port: z.number().int().min(1024).max(65535),
  database: z.string().regex(/^[a-z][a-z0-9_]*$/),
  keepReleases: z.number().int().min(2).max(20),
  keepDumps: z.number().int().min(1).max(100),
  /** NFR-SEC-014: nightly encrypted backups kept. */
  keepBackups: z.number().int().min(2).max(60),
  /** Local time (Europe/Berlin) of the nightly backup, HH:MM. */
  backupAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

const schema = z.strictObject({
  host: z.string().regex(/^[a-z0-9.-]+$/),
  user: z.string().regex(/^[a-z][a-z0-9_-]*$/),
  knownHosts: z.string(),
  targets: z.strictObject({ production: target, staging: target }),
});

export type TargetName = 'production' | 'staging';
export type DeployConfig = z.infer<typeof schema>;

export interface Target extends z.infer<typeof target> {
  readonly name: TargetName;
  readonly host: string;
  readonly user: string;
  readonly knownHosts: string;
  /** Systemd user service. */
  readonly service: string;
  /** Folder for releases and dumps, relative to the home directory. */
  readonly base: string;
  /** Folder of the encrypted secrets, relative to the home directory. */
  readonly credentials: string;
  /** NFR-SEC-014: the database each backup is restored into as a test; emptied afterwards. */
  readonly restoreDatabase: string;
}

export function parseDeployConfig(text: string): DeployConfig {
  const config = schema.parse(parse(text));
  const { production, staging } = config.targets;
  for (const key of ['domain', 'port', 'database'] as const) {
    if (production[key] === staging[key]) throw new Error(`Staging must not share its ${key} with production (NFR-DEP-006).`);
  }
  return config;
}

export function targetFrom(config: DeployConfig, name: TargetName): Target {
  const t = config.targets[name];
  if (t.domain.endsWith('.invalid')) throw new Error(`Set the ${name} domain in config/deploy.yaml first.`);
  return {
    ...t,
    name,
    host: config.host,
    user: config.user,
    knownHosts: resolve(root, config.knownHosts),
    service: `olympic-reading-${name}`,
    base: `olympic-reading/${name}`,
    credentials: `.config/olympic-reading/${name}/credentials`,
    // Uberspace database names start with the account name.
    restoreDatabase: `${t.database}_restore`,
  };
}

export function loadTarget(name: string): Target {
  if (name !== 'production' && name !== 'staging') throw new Error('The target must be "production" or "staging".');
  return targetFrom(parseDeployConfig(readFileSync(resolve(root, 'config', 'deploy.yaml'), 'utf8')), name);
}
