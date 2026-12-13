import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import type { Pool } from './db/pool.ts';

/** What every module receives when the app starts. */
export interface ModuleContext<Settings = Record<string, never>> {
  /** The module's own validated settings from config/app.yaml. */
  readonly settings: Settings;
  /** The shared connection pool. Each module queries only its own tables, through its own db/ folder. */
  readonly db: Pool;
  /** Facts about the running app that modules may read. */
  readonly app: {
    readonly version: string;
    readonly enabledModules: readonly string[];
  };
}

/** A recurring background task owned by a module. Runs only while its module is enabled. */
export interface Job {
  readonly name: string;
  readonly intervalMs: number;
  /** Also run once shortly after start, so restarts (e.g. deployments) cannot postpone it forever. */
  readonly runOnStart?: boolean;
  run(): Promise<void>;
}

type SettingsSchema = z.ZodObject;

/**
 * A feature module. Each module lives in its own folder under src/server/modules and is
 * listed once in src/server/registry.ts. Other code may only import its index.ts.
 */
export interface ServerModule<S extends SettingsSchema = SettingsSchema> {
  /** Lower-case name used in config/app.yaml and as the API prefix /api/<name>. */
  readonly name: string;
  /** Core modules are always on and cannot be switched off (NFR-CFG-005). */
  readonly core?: boolean;
  /** Modules that must also be enabled. */
  readonly dependsOn?: readonly string[];
  /** Schema of the module's own settings. Give every field a default. */
  readonly settings?: S;
  /** Registers the module's routes, mounted under /api/<name>. */
  routes?(scope: FastifyInstance, ctx: ModuleContext<z.infer<S>>): Promise<void> | void;
  /** Background jobs, started only when the module is enabled. */
  jobs?(ctx: ModuleContext<z.infer<S>>): readonly Job[];
}

/** Helper that keeps a module's settings type when it is defined. */
export function defineModule<S extends SettingsSchema>(module: ServerModule<S>): ServerModule<S> {
  return module;
}

export type Registry = readonly ServerModule[];

export const MODULE_NAME = /^[a-z][a-z0-9]{1,30}$/;
