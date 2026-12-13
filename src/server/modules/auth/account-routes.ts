import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { id, LIMITS, text } from '../../core/security/text.ts';
import type { Auth, AuthSecrets } from './auth.ts';
import { withTransaction } from '../../core/db/pool.ts';
import { appRolesOf, deleteUser, encryptedEmailOf, findProfile, removePasskey, setDisplayName, signInMethods, usersWithAppRole } from './db/users.ts';
import { deletionParts, FRESH_SESSION_MS } from './deletion.ts';
import { decryptEmail } from './email.ts';
import { PASSWORD } from './password.ts';
import { forwardCookies } from './routes.ts';

export interface AccountRouteOptions {
  readonly auth: Auth;
  readonly secrets: AuthSecrets;
  readonly limits: { readonly attempts: number };
  /** The app role that must never be left without anyone (FR-ACC-001). */
  readonly appAdmin: string;
}

/** Account settings on the Me screen (FR-ACC-002 to FR-ACC-005), for the signed-in user only. */
export function accountRoutes(scope: FastifyInstance, ctx: ModuleContext, options: AccountRouteOptions): void {
  const { auth, secrets } = options;
  const ATTEMPTS = { max: options.limits.attempts, timeWindow: 15 * 60_000 };
  const me = (request: { actorId?: string | null }) => request.actorId ?? '';

  // What the settings show: the address (only to its owner), the name and the ways to sign in.
  scope.get('/account', { config: { permission: 'signedIn', audit: false } }, async (request) => {
    const userId = me(request);
    const encrypted = await encryptedEmailOf(ctx.db, userId);
    const profile = await findProfile(ctx.db, userId);
    return {
      email: encrypted ? await decryptEmail(encrypted, secrets.emailKey) : null,
      displayName: profile?.displayName ?? '',
      ...(await signInMethods(ctx.db, userId)),
    };
  });

  // FR-ACC-003: 1 to 40 characters, cleaned like all text.
  scope.put(
    '/display-name',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.display_name' } },
      schema: { body: z.strictObject({ displayName: text(LIMITS.displayName) }) },
    },
    async (request) => {
      const { displayName } = request.body as { displayName: string };
      await setDisplayName(ctx.db, me(request), displayName);
      return { user: await findProfile(ctx.db, me(request)) };
    },
  );

  // FR-ACC-004: the current password is needed; every other session is signed out.
  scope.post(
    '/password',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.password_changed' }, rateLimit: ATTEMPTS },
      schema: {
        body: z.strictObject({
          currentPassword: z.string().min(1).max(PASSWORD.max),
          newPassword: z.string().min(PASSWORD.min).max(PASSWORD.max),
        }),
      },
    },
    async (request, reply) => {
      const body = request.body as { currentPassword: string; newPassword: string };
      if (!(await signInMethods(ctx.db, me(request))).password) return reply.code(400).send({ error: 'no_password' });
      let result;
      try {
        result = await auth.api.changePassword({
          body: { currentPassword: body.currentPassword, newPassword: body.newPassword, revokeOtherSessions: true },
          headers: new Headers({ cookie: request.headers.cookie ?? '' }),
          returnHeaders: true,
        });
      } catch {
        return reply.code(400).send({ error: 'invalid_credentials' });
      }
      // The session this device uses is renewed; all others end.
      forwardCookies(reply, result.headers);
      return { status: 'saved' };
    },
  );

  // FR-ACC-001: deleting one's account. Only from a session signed in within the last minutes,
  // never by the only app admin, never leaving a group with members but without an admin. The
  // account's data goes with it; audit events keep only its random ID.
  scope.post(
    '/delete-account',
    { config: { permission: 'signedIn', audit: { action: 'auth.account_deleted' } }, schema: { body: z.strictObject({}) } },
    async (request, reply) => {
      const userId = me(request);
      const headers = new Headers({ cookie: request.headers.cookie ?? '' });
      const session = await auth.api.getSession({ headers, query: { disableRefresh: true } });
      if (!session || Date.now() - new Date(session.session.createdAt).getTime() > FRESH_SESSION_MS) {
        return reply.code(403).send({ error: 'sign_in_again' });
      }
      if ((await appRolesOf(ctx.db, userId)).includes(options.appAdmin) && (await usersWithAppRole(ctx.db, options.appAdmin)).length <= 1) {
        return reply.code(409).send({ error: 'last_app_admin' });
      }
      const parts = deletionParts(ctx.db);
      for (const part of parts) {
        const blocker = await part.blocker(ctx.db, userId);
        if (blocker) return reply.code(409).send(blocker);
      }
      const signedOut = await auth.api.signOut({ headers, returnHeaders: true });
      await withTransaction(ctx.db, async (tx) => {
        for (const part of parts) await part.before?.(tx, userId);
        await deleteUser(tx, userId);
      });
      forwardCookies(reply, signedOut.headers);
      return { status: 'deleted' };
    },
  );

  // FR-ACC-005: a removed passkey no longer works; the last way to sign in stays.
  scope.delete(
    '/passkeys/:passkeyId',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.passkey_removed', target: 'passkeyId' } },
      schema: { params: z.strictObject({ passkeyId: id }) },
    },
    async (request, reply) => {
      const { passkeyId } = request.params as { passkeyId: string };
      const outcome = await removePasskey(ctx.db, me(request), passkeyId);
      if (outcome === 'not_found') return reply.code(404).send({ error: 'not_found' });
      if (outcome === 'last_method') return reply.code(409).send({ error: 'last_method' });
      return { status: 'removed' };
    },
  );
}
