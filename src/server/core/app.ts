import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { AUDIT_ACTION, resultFor, type AuditSink, type RouteAudit } from './audit.ts';
import { enabledModuleNames, type AppConfig } from './config.ts';
import type { Pool } from './db/pool.ts';
import { startJobs } from './jobs.ts';
import { createLogger, errorFields, type Logger } from './log.ts';
import type { AppServices, Identify, Job, ModuleContext, Registry } from './module.ts';
import { checkRouteSchemas } from './security/schemas.ts';
import { isSameOrigin } from './security/origin.ts';
import { decide, isPermission, type AccessResolver, type Permission } from './security/permissions.ts';

export interface BuildOptions {
  readonly config: AppConfig;
  readonly registry: Registry;
  readonly version: string;
  readonly db: Pool;
  readonly audit: AuditSink;
  readonly access: AccessResolver;
  /** Overrides the sign-in module's identification (tests). */
  readonly identify?: Identify;
  readonly logger?: Logger;
  /** Requests per minute and address, for all routes; routes may set a lower config.rateLimit. */
  readonly rateLimitPerMinute?: number;
  /** Number of proxies in front of the app whose X-Forwarded-For may be trusted (Uberspace: 1). */
  readonly trustedProxies?: number;
  /** Folder with the built frontend. Served from the same origin as the API. */
  readonly webRoot?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** NFR-SEC-009: only this site's own files and API; nothing inline, nothing embedded elsewhere. */
export const CONTENT_SECURITY_POLICY = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:'],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  manifestSrc: ["'self'"],
  workerSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
  upgradeInsecureRequests: [],
};

/** Builds the one deployable service: enabled modules' routes and jobs plus the frontend. */
export async function buildApp(options: BuildOptions): Promise<FastifyInstance> {
  const log = options.logger ?? createLogger();
  let identify: Identify = options.identify ?? (async () => null);
  const serverOptions: FastifyServerOptions = {
    // Fastify's own logger stays off: it would log addresses and headers. See core/log.ts.
    logger: false,
    // Random request IDs; an ID sent by the client is never trusted (NFR-SEC-012).
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    // Trust X-Forwarded-For only from the first N hops (the Uberspace proxy), so a client cannot
    // fake its address to get around rate limits.
    trustProxy: (_address: string, hop: number) => hop < (options.trustedProxies ?? 0),
    bodyLimit: 100_000,
  };
  const app = Fastify(serverOptions);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('actorId', null);
  app.decorateRequest('accessDenied', false);

  // NFR-SEC-009: security headers and content security policy on every response.
  await app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: CONTENT_SECURITY_POLICY },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
  });
  // Rate limits per address; routes can set stricter ones with config.rateLimit.
  await app.register(rateLimit, {
    global: true,
    max: options.rateLimitPerMinute ?? 600,
    timeWindow: 60_000,
    errorResponseBuilder: (_request, context) => ({ statusCode: context.statusCode, error: 'too_many_requests' }),
  });

  // The random request ID is returned, so a problem can be traced in the logs without personal data.
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    // NFR-SEC-008: anything that changes data must come from this site.
    if (!isSameOrigin(request.method, request.headers.origin, request.headers.host)) {
      request.accessDenied = true;
      return reply.code(403).send({ error: 'forbidden' });
    }
    request.actorId = await identify(request, reply);
    return undefined;
  });

  // NFR-CORE-SEC, NFR-CORE-AUDIT, NFR-SEC-002: every API route declares a permission, an audit
  // event and its input schemas, or the app does not start.
  app.addHook('onRoute', (route) => {
    if (!route.url.startsWith('/api/')) return;
    const name = `${String(route.method)} ${route.url}`;
    const config = route.config as { audit?: RouteAudit; permission?: unknown } | undefined;
    if (!isPermission(config?.permission)) {
      throw new Error(`Route ${name} must declare config.permission ('public', 'signedIn', 'appAdmin' or { group, param }).`);
    }
    const audit = config.audit;
    if (audit === undefined) throw new Error(`Route ${name} must declare config.audit (an action, or false).`);
    if (audit !== false && !AUDIT_ACTION.test(audit.action)) throw new Error(`Route ${route.url} has an invalid audit action "${audit.action}".`);
    checkRouteSchemas(route);
  });

  // Access is checked before input is validated, so a refused request learns nothing from errors.
  app.addHook('preValidation', async (request, reply) => {
    const permission = (request.routeOptions.config as { permission?: Permission }).permission;
    if (permission === undefined) return undefined;
    const decision = await decide(permission, request.actorId, (request.params ?? {}) as Record<string, unknown>, options.access);
    if (decision.allowed) return undefined;
    request.accessDenied = true;
    const error = decision.status === 401 ? 'unauthorized' : decision.status === 403 ? 'forbidden' : 'not_found';
    return reply.code(decision.status).send({ error });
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
    const declared = (request.routeOptions.config as { audit?: RouteAudit } | undefined)?.audit;
    // Refused requests are always recorded, also on routes that otherwise record nothing.
    const audit = declared || (request.accessDenied ? { action: 'access.denied' } : undefined);
    if (!audit) return;
    const raw = 'target' in audit && audit.target ? (request.params as Record<string, unknown> | undefined)?.[audit.target] : undefined;
    try {
      await options.audit.record({
        actorId: request.actorId,
        action: audit.action,
        // Only real IDs are stored; anything else typed into the address is not.
        targetId: typeof raw === 'string' && UUID.test(raw) ? raw.toLowerCase() : null,
        result: request.accessDenied ? 'denied' : resultFor(reply.statusCode),
        requestId: request.id,
      });
    } catch (error) {
      log.error({ event: 'audit_error', reqId: request.id, ...errorFields(error) });
    }
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      // Which fields are wrong, never their values.
      const fields = [...new Set(error.validation.map((issue) => issue.instancePath.replace(/^\//, '').replaceAll('/', '.')))].filter(Boolean);
      return reply.code(400).send({ error: 'invalid_input', fields });
    }
    const status = error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 429) return reply.code(429).send({ error: 'too_many_requests' });
    if (status === 500) {
      log.error({ event: 'error', reqId: request.id, route: request.routeOptions.url ?? null, ...errorFields(error) });
      return reply.code(500).send({ error: 'internal' });
    }
    return reply.code(status).send({ error: status === 413 ? 'too_large' : status === 415 ? 'unsupported_media_type' : 'bad_request' });
  });

  const enabledModules = enabledModuleNames(options.config);
  const jobs: (Job & { module: string })[] = [];
  const services: Partial<AppServices> = {};
  const identifiers: string[] = [];

  for (const module of options.registry) {
    const moduleConfig = options.config.modules[module.name];
    if (!moduleConfig?.enabled) continue;
    const ctx: ModuleContext<Record<string, unknown>> = {
      settings: moduleConfig.settings,
      db: options.db,
      app: { version: options.version, enabledModules },
      log,
      services,
    };
    if (module.services) Object.assign(services, await module.services(ctx as never));
    if (module.identify) {
      identifiers.push(module.name);
      if (identifiers.length > 1) throw new Error(`Only one module may identify users; found ${identifiers.join(' and ')}.`);
      if (!options.identify) identify = module.identify(ctx as never);
    }
    if (module.routes) {
      const routes = module.routes.bind(module);
      await app.register(async (scope) => routes(scope, ctx as never), { prefix: `/api/${module.name}` });
    }
    for (const job of module.jobs?.(ctx as never) ?? []) jobs.push({ ...job, module: module.name });
  }

  const webRoot = options.webRoot;
  const serveWeb = webRoot !== undefined && existsSync(webRoot);
  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      // NFR-REL-004: build files have content hashes in their names and never change; everything
      // else, the page above all, is checked on every start so a new release loads at once.
      cacheControl: false,
      setHeaders: (reply, path) => {
        reply.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (serveWeb && request.method === 'GET' && path !== '/api' && !path.startsWith('/api/')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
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
    /** True when a security check refused the request; it is then audited as denied. */
    accessDenied: boolean;
  }
  interface FastifyContextConfig {
    /** Required for every /api route: see core/audit.ts. */
    audit?: RouteAudit;
    /** Required for every /api route: see core/security/permissions.ts. */
    permission?: Permission;
  }
}
