import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { id, LIMITS, text } from '../../core/security/text.ts';
import type { Auth, AuthSecrets } from './auth.ts';
import { withTransaction } from '../../core/db/pool.ts';
import { appRolesOf, deleteUser, encryptedEmailOf, findProfile, removePasskey, setDisplayName, signInMethods, usersWithAppRole } from './db/users.ts';
import { deletionParts, FRESH_SESSION_MS } from './deletion.ts';
import { Cooldown } from './cooldown.ts';
import { decryptEmail, emailInput, emailLookup } from './email.ts';
import { errorFields } from '../../core/log.ts';
import { PASSWORD } from './password.ts';
import { code, forwardCookies } from './routes.ts';

export interface AccountRouteOptions {
  readonly auth: Auth;
  readonly secrets: AuthSecrets;
  readonly limits: { readonly codeRequests: number; readonly attempts: number };
  /** Seconds before another code can be sent to the same address. */
  readonly codeCooldownSeconds: number;
  /** The app role that must never be left without anyone (FR-ACC-001). */
  readonly appAdmin: string;
}

/** Account settings on the Me screen (FR-ACC-002 to FR-ACC-005), for the signed-in user only. */
export function accountRoutes(scope: FastifyInstance, ctx: ModuleContext, options: AccountRouteOptions): void {
  const { auth, secrets } = options;
  const ATTEMPTS = { max: options.limits.attempts, timeWindow: 15 * 60_000 };
  const CODE_REQUESTS = { max: options.limits.codeRequests, timeWindow: 15 * 60_000 };
  const cooldown = new Cooldown(options.codeCooldownSeconds);
  const me = (request: { actorId?: string | null }) => request.actorId ?? '';
  const cookies = (request: { headers: { cookie?: string | undefined } }) => new Headers({ cookie: request.headers.cookie ?? '' });
  /** Whether this device signed in within the last minutes; asked before what cannot be undone. */
  const signedInJustNow = async (headers: Headers) => {
    const session = await auth.api.getSession({ headers, query: { disableRefresh: true } });
    return session !== null && Date.now() - new Date(session.session.createdAt).getTime() <= FRESH_SESSION_MS;
  };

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
          headers: cookies(request),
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

  // FR-ACC-008: step 1, a code to the new address. Whoever holds the address can reset the password,
  // so this needs a session signed in within the last minutes. The answer is the same when the
  // address belongs to another account; no code is sent then.
  scope.post(
    '/email/code',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.email_change_code' }, rateLimit: CODE_REQUESTS },
      schema: { body: z.strictObject({ email: emailInput }) },
    },
    async (request, reply) => {
      const { email } = request.body as { email: string };
      const headers = cookies(request);
      if (!(await signedInJustNow(headers))) return reply.code(403).send({ error: 'sign_in_again' });
      const encrypted = await encryptedEmailOf(ctx.db, me(request));
      if (encrypted && (await decryptEmail(encrypted, secrets.emailKey)) === email) return reply.code(400).send({ error: 'same_email' });
      const newEmail = emailLookup(email, secrets.emailHashKey);
      const wait = cooldown.take(newEmail);
      if (wait > 0) return reply.code(429).header('retry-after', String(wait)).send({ error: 'wait', retryAfter: wait });
      const language = (await findProfile(ctx.db, me(request)))?.language ?? 'en';
      await auth.forRecipient({ email, language }, () => auth.api.requestEmailChangeEmailOTP({ body: { newEmail }, headers }));
      return reply.code(202).send({ status: 'sent', retryAfter: options.codeCooldownSeconds });
    },
  );

  // FR-ACC-008: step 2, with the code. Until here the old address stays; both get a notice.
  scope.post(
    '/email',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.email_changed' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ email: emailInput, code }) },
    },
    async (request, reply) => {
      const body = request.body as { email: string; code: string };
      const encrypted = await encryptedEmailOf(ctx.db, me(request));
      const old = encrypted ? await decryptEmail(encrypted, secrets.emailKey) : null;
      const language = (await findProfile(ctx.db, me(request)))?.language ?? 'en';
      let result;
      try {
        result = await auth.forRecipient({ email: body.email, language }, () =>
          auth.api.changeEmailEmailOTP({
            body: { newEmail: emailLookup(body.email, secrets.emailHashKey), otp: body.code },
            headers: cookies(request),
            returnHeaders: true,
          }),
        );
      } catch {
        return reply.code(400).send({ error: 'invalid_code' });
      }
      forwardCookies(reply, result.headers);
      for (const address of [old, body.email]) {
        if (!address) continue;
        void ctx.services.mailer
          ?.send(address, 'email-changed', language, {})
          .catch((error: unknown) => ctx.log.error({ event: 'mail_error', ...errorFields(error) }));
      }
      return { email: body.email };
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
      const headers = cookies(request);
      if (!(await signedInJustNow(headers))) return reply.code(403).send({ error: 'sign_in_again' });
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
