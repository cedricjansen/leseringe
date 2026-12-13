import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { enabledModuleNames, type AppConfig } from './config.ts';
import { startJobs } from './jobs.ts';
import type { Pool } from './db/pool.ts';
import type { Job, ModuleContext, Registry } from './module.ts';

export interface BuildOptions {
  readonly config: AppConfig;
  readonly registry: Registry;
  readonly version: string;
  readonly db: Pool;
  /** Folder with the built frontend. Served from the same origin as the API. */
  readonly webRoot?: string;
  readonly onJobError?: (job: string, error: unknown) => void;
}

/** Builds the one deployable service: enabled modules' routes and jobs plus the frontend. */
export async function buildApp(options: BuildOptions): Promise<FastifyInstance> {
  // Request logging and its privacy rules come with T03 (NFR-LOG-001..004).
  const app = Fastify({ logger: false });
  const enabledModules = enabledModuleNames(options.config);
  const jobs: (Job & { module: string })[] = [];

  for (const module of options.registry) {
    const moduleConfig = options.config.modules[module.name];
    if (!moduleConfig?.enabled) continue;
    const ctx: ModuleContext<Record<string, unknown>> = {
      settings: moduleConfig.settings,
      db: options.db,
      app: { version: options.version, enabledModules },
    };
    if (module.routes) {
      const routes = module.routes.bind(module);
      await app.register(async (scope) => routes(scope, ctx as never), { prefix: `/api/${module.name}` });
    }
    for (const job of module.jobs?.(ctx as never) ?? []) jobs.push({ ...job, module: module.name });
  }

  const webRoot = options.webRoot;
  const serveWeb = webRoot !== undefined && existsSync(webRoot);
  if (serveWeb) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (serveWeb && request.method === 'GET' && path !== '/api' && !path.startsWith('/api/')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found' });
  });

  const scheduler = startJobs(jobs, options.onJobError ?? (() => undefined));
  app.decorate('jobNames', scheduler.jobs);
  app.addHook('onClose', async () => {
    scheduler.stop();
  });

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Names of the running background jobs, as module.job. */
    jobNames: readonly string[];
  }
}
