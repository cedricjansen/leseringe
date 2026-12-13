import type { FastifyRequest } from 'fastify';
import { createPool } from '../src/server/core/db/pool.ts';
import { createLogger } from '../src/server/core/log.ts';
import type { AccessResolver } from '../src/server/core/security/permissions.ts';

/** Grants nothing: no app roles, no memberships. */
export const noAccess: AccessResolver = { appRoles: async () => [], groupRole: async () => null };

/** Signs in whoever sends "x-test-user" (tests only; real sign-in comes with T06). */
export const testIdentify = async (request: FastifyRequest) => {
  const value = request.headers['x-test-user'];
  return typeof value === 'string' ? value : null;
};

/** Options for buildApp in tests that need neither a database nor output. */
export function testOptions() {
  return {
    // Never connected unless a route queries.
    db: createPool('postgres://unused@127.0.0.1:1/none'),
    audit: { record: async () => undefined },
    access: noAccess,
    logger: createLogger(() => undefined),
  };
}

/** Headers of a same-origin request that changes data. */
export const sameOrigin = { origin: 'http://localhost', host: 'localhost' };
