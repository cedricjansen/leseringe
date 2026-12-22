import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { text } from '../../core/security/text.ts';
import type { Auth, AuthSecrets } from './auth.ts';
import { errorFields } from '../../core/log.ts';
import { Cooldown } from './cooldown.ts';
import { accountLanguage, deleteUser, findProfile, hasAccount, setLanguage } from './db/users.ts';
import { emailInput, emailLookup, encryptEmail } from './email.ts';
import { hashPassword, PASSWORD } from './password.ts';

export const language = z.string().regex(/^[a-z]{2,3}$/);
const password = z.string().min(PASSWORD.min).max(PASSWORD.max);
export const code = z.string().regex(/^\d{6}$/);
/** An invitation token (FR-AUTH-006): checked by the groups module. */
export const invitation = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const invalidInvitation = { error: 'invitation_invalid' };

export interface AuthRouteOptions {
  readonly auth: Auth;
  readonly secrets: AuthSecrets;
  /** NFR-SEC-007: per address and 15 minutes, requests for codes and sign-in attempts. */
  readonly limits: { readonly codeRequests: number; readonly attempts: number };
  /** Seconds before another code can be sent to the same address for the same purpose. */
  readonly codeCooldownSeconds: number;
}

/** Passes on the session cookie Better Auth sets or clears. */
export function forwardCookies(reply: FastifyReply, headers: Headers | null | undefined): void {
  for (const cookie of headers?.getSetCookie() ?? []) reply.header('set-cookie', cookie);
}

/**
 * Sign-up, sign-in, sign-out and password reset (FR-AUTH-001, -002, -007, -010). Answers never
 * reveal whether an address has an account.
 */
export function authRoutes(scope: FastifyInstance, ctx: ModuleContext, options: AuthRouteOptions): void {
  const { auth, secrets } = options;
  const CODE_REQUESTS = { max: options.limits.codeRequests, timeWindow: 15 * 60_000 };
  const ATTEMPTS = { max: options.limits.attempts, timeWindow: 15 * 60_000 };
  const lookup = (email: string) => emailLookup(email, secrets.emailHashKey);
  const cooldown = new Cooldown(options.codeCooldownSeconds);

  /** Refuses another code too soon; the answer tells the app how long to wait. */
  const tooSoon = (reply: FastifyReply, key: string): boolean => {
    const wait = cooldown.take(key);
    if (wait === 0) return false;
    void reply.code(429).header('retry-after', String(wait)).send({ error: 'wait', retryAfter: wait });
    return true;
  };
  const sent = { status: 'sent', retryAfter: options.codeCooldownSeconds };

  // Who is signed in, and which ways to sign in this app offers.
  scope.get('/session', { config: { permission: 'public', audit: false } }, async (request) => ({
    user: request.actorId ? ((await findProfile(ctx.db, request.actorId)) ?? null) : null,
    google: auth.google,
  }));

  /** FR-AUTH-006: whether a link is valid. Without the groups module, nobody can sign up. */
  const invitationValid = async (token: string) => (await ctx.services.invitations?.find(token)) !== undefined;

  // FR-AUTH-001: step 1 of sign-up, a code to the address. Nothing is stored about the person yet.
  scope.post(
    '/sign-up/code',
    {
      config: { permission: 'public', audit: { action: 'auth.sign_up_code' }, rateLimit: CODE_REQUESTS },
      schema: { body: z.strictObject({ email: emailInput, language, invitation }) },
    },
    async (request, reply) => {
      const { email, language: lang, invitation: token } = request.body as { email: string; language: string; invitation: string };
      if (!(await invitationValid(token))) return reply.code(403).send(invalidInvitation);
      const key = lookup(email);
      if (tooSoon(reply, `sign-up:${key}`)) return reply;
      const existing = await accountLanguage(ctx.db, key);
      if (existing === undefined) {
        await auth.forRecipient({ email, language: lang }, () => auth.api.sendVerificationOTP({ body: { email: key, type: 'sign-in' } }));
      } else {
        // The answer is the same; only the mailbox owner learns that the account exists.
        void ctx.services.mailer
          ?.send(email, 'account-exists', existing ?? lang, {})
          .catch((error: unknown) => ctx.log.error({ event: 'mail_error', ...errorFields(error) }));
      }
      return reply.code(202).send(sent);
    },
  );

  // FR-AUTH-002: step 2, with the code. Only now is the account made, so a password chosen by
  // someone without access to the mailbox is never stored.
  scope.post(
    '/sign-up',
    {
      config: { permission: 'public', audit: { action: 'auth.sign_up' }, rateLimit: ATTEMPTS },
      // FR-AUTH-008: without a password, the app makes a passkey right after.
      schema: { body: z.strictObject({ email: emailInput, code, displayName: text(40), password: password.optional(), language, invitation }) },
    },
    async (request, reply) => {
      const body = request.body as { email: string; code: string; displayName: string; password?: string; language: string; invitation: string };
      if (!(await invitationValid(body.invitation))) return reply.code(403).send(invalidInvitation);
      const key = lookup(body.email);
      if (await hasAccount(ctx.db, key)) return reply.code(400).send({ error: 'invalid_code' });
      const passwordHash = body.password === undefined ? undefined : await hashPassword(body.password);
      let result;
      try {
        result = await auth.api.signInEmailOTP({
          body: { email: key, otp: body.code, name: body.displayName, emailEncrypted: await encryptEmail(body.email, secrets.emailKey), language: body.language },
          returnHeaders: true,
        });
      } catch {
        return reply.code(400).send({ error: 'invalid_code' });
      }
      const userId = result.response.user.id;
      try {
        if (passwordHash !== undefined) {
          const context = await auth.context();
          await context.internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: passwordHash });
        }
      } catch (error) {
        await deleteUser(ctx.db, userId);
        throw error;
      }
      // FR-AUTH-002: the new account joins the inviting group. A link revoked or used up a moment
      // ago takes the account away again: none exists without a valid link (FR-AUTH-006).
      const joined = await ctx.services.invitations?.redeem(body.invitation, userId);
      if (!joined) {
        await deleteUser(ctx.db, userId);
        return reply.code(403).send(invalidInvitation);
      }
      forwardCookies(reply, result.headers);
      request.actorId = userId;
      return reply.code(201).send({ user: await findProfile(ctx.db, userId) });
    },
  );

  scope.post(
    '/sign-in',
    {
      config: { permission: 'public', audit: { action: 'auth.sign_in' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ email: emailInput, password: z.string().min(1).max(PASSWORD.max) }) },
    },
    async (request, reply) => {
      const body = request.body as { email: string; password: string };
      let result;
      try {
        result = await auth.api.signInEmail({ body: { email: lookup(body.email), password: body.password, rememberMe: true }, returnHeaders: true });
      } catch {
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      forwardCookies(reply, result.headers);
      request.actorId = result.response.user.id;
      return { user: await findProfile(ctx.db, result.response.user.id) };
    },
  );

  scope.post(
    '/sign-out',
    { config: { permission: 'signedIn', audit: { action: 'auth.sign_out' } }, schema: { body: z.strictObject({}) } },
    async (request, reply) => {
      const result = await auth.api.signOut({ headers: new Headers({ cookie: request.headers.cookie ?? '' }), returnHeaders: true });
      forwardCookies(reply, result.headers);
      return { status: 'signed_out' };
    },
  );

  scope.put(
    '/language',
    { config: { permission: 'signedIn', audit: { action: 'auth.language' } }, schema: { body: z.strictObject({ language }) } },
    async (request) => {
      await setLanguage(ctx.db, request.actorId ?? '', (request.body as { language: string }).language);
      return { status: 'saved' };
    },
  );

  // FR-AUTH-007: the answer is the same whether or not the address has an account.
  scope.post(
    '/reset/code',
    {
      config: { permission: 'public', audit: { action: 'auth.reset_code' }, rateLimit: CODE_REQUESTS },
      schema: { body: z.strictObject({ email: emailInput, language }) },
    },
    async (request, reply) => {
      const { email, language: lang } = request.body as { email: string; language: string };
      if (tooSoon(reply, `reset:${lookup(email)}`)) return reply;
      await auth.forRecipient({ email, language: lang }, () => auth.api.requestPasswordResetEmailOTP({ body: { email: lookup(email) } }));
      return reply.code(202).send(sent);
    },
  );

  scope.post(
    '/reset',
    {
      config: { permission: 'public', audit: { action: 'auth.reset' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ email: emailInput, code, password }) },
    },
    async (request, reply) => {
      const body = request.body as { email: string; code: string; password: string };
      const key = lookup(body.email);
      try {
        await auth.api.resetPasswordEmailOTP({ body: { email: key, otp: body.code, password: body.password } });
      } catch {
        return reply.code(400).send({ error: 'invalid_code' });
      }
      const result = await auth.api.signInEmail({ body: { email: key, password: body.password, rememberMe: true }, returnHeaders: true });
      forwardCookies(reply, result.headers);
      request.actorId = result.response.user.id;
      return { user: await findProfile(ctx.db, result.response.user.id) };
    },
  );
}
