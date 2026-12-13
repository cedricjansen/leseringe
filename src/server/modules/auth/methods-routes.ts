import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ModuleContext } from '../../core/module.ts';
import type { Auth, AuthSecrets } from './auth.ts';
import { encryptedEmailOf, findProfile } from './db/users.ts';
import { decryptEmail } from './email.ts';
import { forwardCookies, invalidInvitation, invitation, language } from './routes.ts';

/** Where Google sends people back to, and where a failed attempt ends (with ?error=…). */
const AFTER_GOOGLE = { callbackURL: '/group', newUserCallbackURL: '/group?joined=1', errorCallbackURL: '/' } as const;

const base64url = z.string().max(16_384).regex(/^[A-Za-z0-9_-]*$/);
const transports = z.array(z.enum(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb'])).max(8);
/** Extension results are not signed and not used; only their size is bounded (body limit). */
const extensions = z.record(z.string().max(64), z.unknown());

/** A new passkey from the browser (WebAuthn RegistrationResponseJSON). */
const registration = z.strictObject({
  id: base64url,
  rawId: base64url,
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: extensions,
  response: z.strictObject({
    clientDataJSON: base64url,
    attestationObject: base64url,
    authenticatorData: base64url.optional(),
    transports: transports.optional(),
    publicKeyAlgorithm: z.number().int().optional(),
    publicKey: base64url.optional(),
  }),
});

/** A passkey's answer when signing in (WebAuthn AuthenticationResponseJSON). */
const assertion = z.strictObject({
  id: base64url,
  rawId: base64url,
  type: z.literal('public-key'),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: extensions,
  response: z.strictObject({
    clientDataJSON: base64url,
    authenticatorData: base64url,
    signature: base64url,
    userHandle: base64url.optional(),
  }),
});

type PasskeyAnswer = NonNullable<Parameters<Auth['api']['verifyPasskeyAuthentication']>[0]>['body']['response'];

export interface MethodRouteOptions {
  readonly auth: Auth;
  readonly secrets: AuthSecrets;
  readonly limits: { readonly codeRequests: number; readonly attempts: number };
}

/**
 * Sign-in with Google (FR-AUTH-004) and with passkeys (FR-AUTH-008). Better Auth does the work;
 * these routes add the app's checks, and pass its cookies (OAuth state, passkey challenge) on.
 */
export function methodRoutes(scope: FastifyInstance, ctx: ModuleContext, options: MethodRouteOptions): void {
  const { auth, secrets } = options;
  const ATTEMPTS = { max: options.limits.attempts, timeWindow: 15 * 60_000 };
  const headersOf = (cookie: string | undefined) => new Headers({ cookie: cookie ?? '' });

  if (auth.google) {
    // FR-AUTH-004: the address to send the browser to. With an invitation, a new account may be
    // made (FR-AUTH-006); without one, only people who have an account get in.
    scope.post(
      '/google',
      {
        config: { permission: 'public', audit: { action: 'auth.google_start' }, rateLimit: ATTEMPTS },
        schema: { body: z.strictObject({ invitation: invitation.optional(), language }) },
      },
      async (request, reply) => {
        const body = request.body as { invitation?: string; language: string };
        if (body.invitation !== undefined && (await ctx.services.invitations?.find(body.invitation)) === undefined) {
          return reply.code(403).send(invalidInvitation);
        }
        const result = await auth.api.signInSocial({
          body: {
            provider: 'google',
            ...AFTER_GOOGLE,
            disableRedirect: true,
            requestSignUp: body.invitation !== undefined,
            additionalData: { language: body.language, ...(body.invitation ? { invitation: body.invitation } : {}) },
          },
          headers: headersOf(request.headers.cookie),
          returnHeaders: true,
        });
        forwardCookies(reply, result.headers);
        return { url: result.response.url };
      },
    );

    // Google sends the browser back here. Better Auth checks the state, exchanges the code and
    // signs the person in; failures go to the app's start with ?error=….
    scope.get(
      '/callback/google',
      {
        config: { permission: 'public', audit: { action: 'auth.google' }, rateLimit: ATTEMPTS },
        schema: {
          querystring: z.strictObject({
            code: z.string().max(2048).optional(),
            state: z.string().max(2048).optional(),
            error: z.string().max(200).optional(),
            error_description: z.string().max(1000).optional(),
            iss: z.string().max(200).optional(),
            scope: z.string().max(1000).optional(),
            authuser: z.string().max(10).optional(),
            prompt: z.string().max(100).optional(),
            hd: z.string().max(255).optional(),
          }),
        },
      },
      async (request, reply) => {
        const { code, state, error, iss } = request.query as Record<string, string | undefined>;
        const query = Object.fromEntries(Object.entries({ code, state, error, iss }).filter(([, v]) => v !== undefined));
        const response = (await auth.api.callbackOAuth({
          params: { id: 'google' },
          query,
          headers: headersOf(request.headers.cookie),
          asResponse: true,
        })) as Response;
        forwardCookies(reply, response.headers);
        // Only paths of this app: Better Auth builds them from the fixed URLs above.
        const location = response.headers.get('location') ?? '/?error=google';
        return reply.redirect(location.startsWith('/') && !location.startsWith('//') ? location : '/?error=google', 302);
      },
    );
  }

  // FR-AUTH-008: options to make a passkey for the signed-in user. The passkey is named with the
  // person's address and name, which only their device shows.
  scope.post(
    '/passkey/register/options',
    { config: { permission: 'signedIn', audit: false, rateLimit: ATTEMPTS }, schema: { body: z.strictObject({}) } },
    async (request, reply) => {
      const userId = request.actorId ?? '';
      const encrypted = await encryptedEmailOf(ctx.db, userId);
      const email = encrypted ? await decryptEmail(encrypted, secrets.emailKey) : undefined;
      const profile = await findProfile(ctx.db, userId);
      const result = await auth.api.generatePasskeyRegistrationOptions({
        headers: headersOf(request.headers.cookie),
        query: email ? { name: email } : {},
        returnHeaders: true,
      });
      forwardCookies(reply, result.headers);
      const user = { ...result.response.user, displayName: profile?.displayName ?? result.response.user.displayName };
      return { ...result.response, user };
    },
  );

  scope.post(
    '/passkey/register',
    {
      config: { permission: 'signedIn', audit: { action: 'auth.passkey_added' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ response: registration }) },
    },
    async (request, reply) => {
      try {
        await auth.api.verifyPasskeyRegistration({
          body: { response: (request.body as { response: Record<string, unknown> }).response },
          headers: headersOf(request.headers.cookie),
        });
      } catch {
        return reply.code(400).send({ error: 'passkey_failed' });
      }
      return reply.code(201).send({ status: 'saved' });
    },
  );

  // FR-AUTH-008: sign-in without an address: the device offers its passkeys for this app.
  scope.post(
    '/passkey/sign-in/options',
    { config: { permission: 'public', audit: false, rateLimit: ATTEMPTS }, schema: { body: z.strictObject({}) } },
    async (request, reply) => {
      const result = await auth.api.generatePasskeyAuthenticationOptions({ headers: headersOf(request.headers.cookie), returnHeaders: true });
      forwardCookies(reply, result.headers);
      return result.response;
    },
  );

  scope.post(
    '/passkey/sign-in',
    {
      config: { permission: 'public', audit: { action: 'auth.passkey_sign_in' }, rateLimit: ATTEMPTS },
      schema: { body: z.strictObject({ response: assertion }) },
    },
    async (request, reply) => {
      let result;
      try {
        result = await auth.api.verifyPasskeyAuthentication({
          // zod leaves out fields that are absent, as the library's type expects.
          body: { response: (request.body as { response: PasskeyAnswer }).response },
          headers: headersOf(request.headers.cookie),
          returnHeaders: true,
        });
      } catch {
        return reply.code(401).send({ error: 'passkey_failed' });
      }
      forwardCookies(reply, result.headers);
      const userId = result.response.session.userId;
      request.actorId = userId;
      return { user: await findProfile(ctx.db, userId) };
    },
  );
}
