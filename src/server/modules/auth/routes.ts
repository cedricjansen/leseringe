import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import { text } from '../../core/security/text.ts';
import type { Auth, AuthSecrets } from './auth.ts';
import { deleteUser, findProfile, hasAccount, setLanguage } from './db/users.ts';
import { emailInput, emailLookup, encryptEmail } from './email.ts';
import { hashPassword, PASSWORD } from './password.ts';

const language = z.string().regex(/^[a-z]{2,3}$/);
const password = z.string().min(PASSWORD.min).max(PASSWORD.max);
const code = z.string().regex(/^\d{6}$/);

export interface AuthRouteOptions {
  readonly auth: Auth;
  readonly secrets: AuthSecrets;
  readonly signUp: boolean;
  /** NFR-SEC-007: per address and 15 minutes, requests for codes and sign-in attempts. */
  readonly limits: { readonly codeRequests: number; readonly attempts: number };
}

/** Passes on the session cookie Better Auth sets or clears. */
function forwardCookies(reply: FastifyReply, headers: Headers | null | undefined): void {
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

  scope.get('/session', { config: { permission: 'public', audit: false } }, async (request) => ({
    user: request.actorId ? ((await findProfile(ctx.db, request.actorId)) ?? null) : null,
    signUp: options.signUp,
  }));

  // FR-AUTH-001: step 1 of sign-up, a code to the address. Nothing is stored about the person yet.
  scope.post(
    '/sign-up/code',
    {
      config: { permission: 'public', audit: { action: 'auth.sign_up_code' }, rateLimit: CODE_REQUESTS },
      schema: { body: z.strictObject({ email: emailInput, language }) },
    },
    async (request, reply) => {
      if (!options.signUp) return reply.code(403).send({ error: 'sign_up_closed' });
      const { email, language: lang } = request.body as { email: string; language: string };
      // An existing account gets no code, but the answer is the same.
      if (!(await hasAccount(ctx.db, lookup(email)))) {
        await auth.forRecipient({ email, language: lang }, () => auth.api.sendVerificationOTP({ body: { email: lookup(email), type: 'sign-in' } }));
      }
      return reply.code(202).send({ status: 'sent' });
    },
  );

  // FR-AUTH-002: step 2, with the code. Only now is the account made, so a password chosen by
  // someone without access to the mailbox is never stored.
  scope.post(
    '/sign-up',
    {
      config: { permission: 'public', audit: { action: 'auth.sign_up' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ email: emailInput, code, displayName: text(40), password, language }) },
    },
    async (request, reply) => {
      if (!options.signUp) return reply.code(403).send({ error: 'sign_up_closed' });
      const body = request.body as { email: string; code: string; displayName: string; password: string; language: string };
      const key = lookup(body.email);
      if (await hasAccount(ctx.db, key)) return reply.code(400).send({ error: 'invalid_code' });
      const passwordHash = await hashPassword(body.password);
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
        const context = await auth.context();
        await context.internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: passwordHash });
      } catch (error) {
        await deleteUser(ctx.db, userId);
        throw error;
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
      await auth.forRecipient({ email, language: lang }, () => auth.api.requestPasswordResetEmailOTP({ body: { email: lookup(email) } }));
      return reply.code(202).send({ status: 'sent' });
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
