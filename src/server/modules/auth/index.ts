import { deletionParts, type AccountDeletion } from './deletion.ts';
import { z } from 'zod';
import { ConfigError } from '../../core/config.ts';
import { defineModule, type ModuleContext } from '../../core/module.ts';
import { readSecret } from '../../core/secrets.ts';
import { createAuth, type Auth, type AuthSecrets } from './auth.ts';
import { accountRoutes } from './account-routes.ts';
import { methodRoutes } from './methods-routes.ts';
import { authRoutes } from './routes.ts';

export { appRolesOf, createUser, findUser, grantAppRole, revokeAppRole, usersWithAppRole, type User } from './db/users.ts';

/** App role that may grant app admin rights to others (FR-RBAC-003). */
export const APP_ADMIN = 'app_admin';

/** Names of the secrets this module needs; set on the server with npm run secrets. */
export const AUTH_SECRETS = { authSecret: 'AUTH_SECRET', emailKey: 'EMAIL_KEY', emailHashKey: 'EMAIL_HASH_KEY' } as const;

/** FR-AUTH-004: the Google client's secret, set on the server with npm run secrets -- set. */
export const GOOGLE_SECRET = 'GOOGLE_CLIENT_SECRET';

const settings = z.strictObject({
  /** Address of the app; cookies are bound to it. */
  baseUrl: z.url({ protocol: /^https?$/ }).default('https://leseringe.de'),
  /** Secure cookies (HTTPS only). Only local development and tests switch this off. */
  secureCookies: z.boolean().default(true),
  /** FR-AUTH-010: days a session lasts without use. */
  sessionDays: z.number().int().min(30).max(400).default(180),
  /**
   * FR-AUTH-004: sign-in with Google, switched on by the Google client's ID (not a secret). Its
   * secret comes from the server's secrets (GOOGLE_CLIENT_SECRET).
   */
  google: z.strictObject({ clientId: z.string().regex(/^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/) }).optional(),
  /** NFR-SEC-007: seconds before a new code can go to the same address. */
  codeCooldownSeconds: z.number().int().min(0).max(3600).default(120),
  /** NFR-SEC-007: per address and 15 minutes. Only the browser tests raise these. */
  limits: z
    .strictObject({ codeRequests: z.number().int().min(1).max(10_000).default(5), attempts: z.number().int().min(1).max(10_000).default(10) })
    .default({ codeRequests: 5, attempts: 10 }),
});

/** Reads the module's secrets: at least 32 characters; development values never in production. */
export function readAuthSecrets(env: NodeJS.ProcessEnv = process.env): AuthSecrets {
  const read = (name: string) => {
    const value = readSecret(name, env)?.trim();
    if (!value || value.length < 32) {
      throw new ConfigError(`Secret ${name} is missing or shorter than 32 characters. On a server: npm run secrets -- generate <target> ${name}`);
    }
    if (env['NODE_ENV'] === 'production' && /^(dev|test)-/.test(value)) throw new ConfigError(`Secret ${name} is a development value.`);
    return value;
  };
  return { authSecret: read(AUTH_SECRETS.authSecret), emailKey: read(AUTH_SECRETS.emailKey), emailHashKey: read(AUTH_SECRETS.emailHashKey) };
}

type Settings = z.infer<typeof settings>;
const instances = new WeakMap<object, { auth: Auth; secrets: AuthSecrets }>();

/** One Better Auth instance per app, shared by the routes and the sign-in check. */
function authFor(ctx: ModuleContext<Settings>) {
  let instance = instances.get(ctx);
  if (!instance) {
    const mailer = ctx.services.mailer;
    if (!mailer) throw new Error('The auth module needs the mail module.');
    const secrets = readAuthSecrets();
    const google = ctx.settings.google;
    let googleClient;
    if (google) {
      const clientSecret = readSecret(GOOGLE_SECRET)?.trim();
      if (!clientSecret || clientSecret.length < 20) {
        throw new ConfigError(`Google sign-in is switched on, but its secret is missing. On the server: npm run secrets -- set <target> ${GOOGLE_SECRET}`);
      }
      googleClient = { clientId: google.clientId, clientSecret };
    }
    const auth = createAuth({
      db: ctx.db,
      mailer,
      log: ctx.log,
      secrets,
      baseUrl: ctx.settings.baseUrl,
      secureCookies: ctx.settings.secureCookies,
      sessionDays: ctx.settings.sessionDays,
      google: googleClient,
      // FR-AUTH-006: the groups module checks links; read when used, as it starts after this one.
      invitations: {
        valid: async (token) => (await ctx.services.invitations?.find(token)) !== undefined,
        redeem: async (token, userId) => (await ctx.services.invitations?.redeem(token, userId)) !== undefined,
      },
    });
    instance = { auth, secrets };
    instances.set(ctx, instance);
  }
  return instance;
}

export type { AccountDeletion, DeletionPart } from './deletion.ts';

declare module '../../core/module.ts' {
  interface AppServices {
    /** FR-ACC-001: checks and tidying of other modules when an account is deleted. */
    accountDeletion: AccountDeletion;
  }
}

/** Core module: users, app roles, and sign-in with email and password (T06), Google and passkeys (T09). */
export const authModule = defineModule({
  name: 'auth',
  core: true,
  dependsOn: ['mail'],
  settings,
  identify(ctx) {
    const { auth } = authFor(ctx);
    return async (request, reply) => {
      const cookie = request.headers.cookie;
      if (!cookie?.includes(auth.cookieName)) return null;
      const result = await auth.api.getSession({ headers: new Headers({ cookie }), returnHeaders: true });
      for (const value of result.headers?.getSetCookie() ?? []) reply.header('set-cookie', value);
      return result.response?.user.id ?? null;
    };
  },
  // FR-ACC-001: later modules add their checks for deleting an account.
  services: (ctx) => ({ accountDeletion: { add: (part) => void deletionParts(ctx.db).push(part) } }),
  routes(scope, ctx) {
    const { auth, secrets } = authFor(ctx);
    authRoutes(scope, ctx as never, { auth, secrets, limits: ctx.settings.limits, codeCooldownSeconds: ctx.settings.codeCooldownSeconds });
    methodRoutes(scope, ctx as never, { auth, secrets, limits: ctx.settings.limits });
    accountRoutes(scope, ctx as never, { auth, secrets, limits: ctx.settings.limits, codeCooldownSeconds: ctx.settings.codeCooldownSeconds, appAdmin: APP_ADMIN });
  },
});
