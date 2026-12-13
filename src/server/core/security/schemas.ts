import type { RouteOptions } from 'fastify';
import { z } from 'zod';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function isStrictObject(schema: unknown): boolean {
  const def = (schema as { _zod?: { def?: { type?: string; catchall?: { _zod?: { def?: { type?: string } } } } } } | undefined)?._zod?.def;
  return def?.type === 'object' && def.catchall?._zod?.def?.type === 'never';
}

/**
 * NFR-SEC-002: every input of an API route is validated against a schema, and anything not in the
 * schema is refused, never silently dropped. Routes without a query schema accept no query string.
 */
export function checkRouteSchemas(route: RouteOptions): void {
  const name = `${String(route.method)} ${route.url}`;
  const methods = Array.isArray(route.method) ? route.method : [route.method];
  const schema = (route.schema ??= {});
  schema.querystring ??= z.strictObject({});
  if (route.url.includes(':') && schema.params === undefined) throw new Error(`Route ${name} has parameters but no params schema.`);
  if (methods.some((m) => BODY_METHODS.has(m)) && schema.body === undefined) throw new Error(`Route ${name} must declare a body schema.`);
  for (const part of ['params', 'querystring', 'body'] as const) {
    if (schema[part] !== undefined && !isStrictObject(schema[part])) {
      throw new Error(`Route ${name}: the ${part} schema must be z.strictObject(...), which refuses unknown fields.`);
    }
  }
}
