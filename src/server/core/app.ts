import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { AUDIT_ACTION, resultFor, type AuditSink, type RouteAudit } from './audit.ts';
import { enabledModuleNames, type AppConfig } from './config.ts';
import type { Pool } from './db/pool.ts';
import { startJobs } from './jobs.ts';
import { createLogger, errorFields, type Logger } from './log.ts';
import type { Job, ModuleContext, Registry } from './module.ts';

export interface BuildOptions {
  readonly config: AppConfig;
  readonly registry: Registry;
  readonly version: string;
  readonly db: Pool;
  readonly audit: AuditSink;
  readonly logger?: Logger;
  /** Folder with the built frontend. Served from the same origin as the API. */
  readonly webRoot?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Builds the one deployable service: enabled modules' routes and jobs plus the frontend. */
export async function buildApp(options: BuildOptions): Promise<FastifyInstance> {
  const log = options.logger ?? createLogger();
  const app = Fastify({
    // Fastify's own logger stays off: it would log addresses and headers. See core/log.ts.
    logger: false,
    // Random request IDs; an ID sent by the client is never trusted (NFR-SEC-012).
    genReqId: () => randomUUID(),
    requestIdHeader: false,
  });
  app.decorateRequest('actorId', null);
  // The random request ID is returned, so a problem can be traced in the logs without personal data.
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  // NFR-CORE-AUDIT: an API route without an audit declaration stops the start.
  app.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/api/')) return;
    const audit = (route.config as { audit?: RouteAudit } | undefined)?.audit;
    if (audit === undefined) {
      throw new Error(`Route ${String(route.method)} ${route.url} must declare config.audit (an action, or false).`);
    }
    if (audit !== false && !AUDIT_ACTION.test(audit.action)) {
      throw new Error(`Route ${route.url} has an invalid audit action "${audit.action}".`);
    }
  });

  app.addHook('onResponse', async (request, reply) => {
    log.info({
      event: 'request',
      reqId: request.id,
      method: request.method,
      route: request.routeOptions.url ?? null,
      status: reply.statusCode,
      ms: reply.elapsedTime,
    });
    const audit = (request.routeOptions.config as { audit?: RouteAudit }).audit;
    if (!audit) return;
    const raw = audit.target ? (request.params as Record<string, unknown> | undefined)?.[audit.target] : undefined;
    try {
      await options.audit.record({
        actorId: request.actorId,
        action: audit.action,
        // Only real IDs are stored; anything else typed into the address is not.
        targetId: typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : null,
        result: resultFor(reply.statusCode),
        requestId: request.id,
      });
    } catch (error) {
      log.error({ event: 'audit_error', reqId: request.id, ...errorFields(error) });
    }
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 500) {
      log.error({ event: 'error', reqId: request.id, route: request.routeOptions.url ?? null, ...errorFields(error) });
      return reply.code(500).send({ error: 'internal' });
    }
    // Input and validation errors get their full treatment in T04.
    return reply.code(status).send({ error: 'bad_request' });
  });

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

  const scheduler = startJobs(jobs, (job, error) => log.error({ event: 'job_error', job, ...errorFields(error) }));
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
  interface FastifyRequest {
    /** Random ID of the signed-in user, or null. Set by sign-in (T06). */
    actorId: string | null;
  }
  interface FastifyContextConfig {
    /** Required for every /api route: see core/audit.ts. */
    audit?: RouteAudit;
  }
}
