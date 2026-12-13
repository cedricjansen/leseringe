import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Pool } from './db/pool.ts';
import type { Logger } from './log.ts';

/**
 * Services that modules offer each other, such as the mailer. A module adds its service to this
 * interface with a declaration in its index.ts, so users get it typed without importing internals.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by declaration merging.
export interface AppServices {}

/** Finds the signed-in user of a request: their random ID, or null. */
export type Identify = (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;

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
  /** The app's logger: allow-listed fields only, never personal data (NFR-LOG-002). */
  readonly log: Logger;
  /** Services of enabled modules earlier in the registry. Declare those you use in dependsOn. */
  readonly services: Partial<AppServices>;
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
  /** Services this module offers to modules after it in the registry. */
  services?(ctx: ModuleContext<z.infer<S>>): Promise<Partial<AppServices>> | Partial<AppServices>;
  /**
   * A sign-in module tells the app who is signed in (NFR-EXT-002). At most one enabled module
   * may do this.
   */
  identify?(ctx: ModuleContext<z.infer<S>>): Identify;
  /** Background jobs, started only when the module is enabled. */
  jobs?(ctx: ModuleContext<z.infer<S>>): readonly Job[];
}

/** Helper that keeps a module's settings type when it is defined. */
export function defineModule<S extends SettingsSchema>(module: ServerModule<S>): ServerModule<S> {
  return module;
}

export type Registry = readonly ServerModule[];

export const MODULE_NAME = /^[a-z][a-z0-9]{1,30}$/;
