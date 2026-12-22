import { AsyncLocalStorage } from 'node:async_hooks';
import { getAuthenticatorName, passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { APIError, getOAuthState } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins/email-otp';
import type { Pool } from '../../core/db/pool.ts';
import { errorFields, type Logger } from '../../core/log.ts';
import type { Mailer } from '../mail/index.ts';
import { authDatabase } from './db/database.ts';
import { deleteUser } from './db/users.ts';
import { emailLookup, encryptEmail } from './email.ts';
import { hashPassword, PASSWORD, verifyPassword } from './password.ts';

export interface AuthSecrets {
  /** Signs session cookies. */
  readonly authSecret: string;
  /** Encrypts email addresses. */
  readonly emailKey: string;
  /** Keys the hash users are found by. */
  readonly emailHashKey: string;
}

export interface AuthOptions {
  readonly db: Pool;
  readonly mailer: Mailer;
  readonly log: Logger;
  readonly secrets: AuthSecrets;
  readonly baseUrl: string;
  readonly secureCookies: boolean;
  readonly sessionDays: number;
  /** FR-AUTH-004: sign-in with Google, when the app has a Google client. */
  readonly google?: { readonly clientId: string; readonly clientSecret: string } | undefined;
  /** FR-AUTH-006: checks and uses the invitation a new Google account comes with. */
  readonly invitations: SignUpGate;
}

/** The invitation check, from the groups module; without it nobody can sign up. */
export interface SignUpGate {
  valid(token: string): Promise<boolean>;
  /** Makes the new user a member of the inviting group; false if the link no longer works. */
  redeem(token: string, userId: string): Promise<boolean>;
}

/** What the app passes through Google's redirect, in Better Auth's signed state. */
export interface GoogleState {
  readonly invitation?: string;
  readonly language?: string;
}

/** The OAuth state of the current request, if it is Google's callback. */
async function googleState(): Promise<GoogleState | null> {
  try {
    const state = (await getOAuthState()) as Record<string, unknown> | null;
    if (!state) return null;
    const pick = (key: string, pattern: RegExp) => {
      const value = state[key];
      return typeof value === 'string' && pattern.test(value) ? value : undefined;
    };
    const invitation = pick('invitation', /^[A-Za-z0-9_-]{43}$/);
    const language = pick('language', /^[a-z]{2,3}$/);
    return { ...(invitation ? { invitation } : {}), ...(language ? { language } : {}) };
  } catch {
    return null;
  }
}

/** A display name from Google's profile, kept to what the app allows (40 characters, printable). */
export function googleDisplayName(profile: { name?: unknown; given_name?: unknown }): string {
  for (const value of [profile.name, profile.given_name]) {
    if (typeof value !== 'string') continue;
    const name = Array.from(value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()).slice(0, 40).join('').trim();
    if (name) return name;
  }
  return '?';
}

/** No sign-in token of Google's is kept: the app only needs to know who signed in. */
const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

/** Codes: six digits, valid ten minutes, three tries, stored only hashed (FR-AUTH-001, NFR-SEC-007, NFR-SEC-016). */
export const CODE = { length: 6, minutes: 10, attempts: 3 } as const;

/** Whom a code is for. Set by the route that asks for a code or uses it, read where the mail is sent or the address stored. */
export interface CodeRecipient {
  readonly email: string;
  readonly language: string;
}

/**
 * Better Auth (NFR-SEC-001) set up for this app. Its own HTTP endpoints are not exposed: the app's
 * routes call it, so every request passes the app's permission, input, CSRF, rate limit and audit
 * checks. It only ever sees the keyed hash of an address, never the address.
 */
export function createAuth(options: AuthOptions) {
  const recipient = new AsyncLocalStorage<CodeRecipient>();
  const origin = new URL(options.baseUrl);
  const google = options.google;

  const auth = betterAuth({
    appName: 'Leseringe',
    baseURL: options.baseUrl,
    secret: options.secrets.authSecret,
    database: authDatabase(options.db),
    telemetry: { enabled: false },
    logger: {
      level: 'error',
      // Better Auth's messages may contain data; only the fact is logged (NFR-LOG-002).
      log: (level) => options.log.error({ event: `auth_${level}` }),
    },
    user: {
      modelName: 'users',
      fields: { name: 'display_name', email: 'email_lookup', emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
      additionalFields: {
        emailEncrypted: { type: 'string', required: false, input: true, returned: false, fieldName: 'email_encrypted' },
        language: { type: 'string', required: false, input: true, fieldName: 'language' },
      },
    },
    session: {
      modelName: 'sessions',
      fields: { userId: 'user_id', token: 'token_hash', expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', createdAt: 'created_at', updatedAt: 'updated_at' },
      // FR-AUTH-010: signed in for months on a device that is used; each day of use extends it.
      expiresIn: options.sessionDays * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
    },
    ...(google
      ? {
          socialProviders: {
            google: {
              clientId: google.clientId,
              clientSecret: google.clientSecret,
              prompt: 'select_account' as const,
              // FR-AUTH-006: a new account only with an invitation (requestSignUp, routes.ts).
              disableImplicitSignUp: true,
              // NFR-SEC-017: Better Auth sees only the keyed hash; the address is kept encrypted.
              // An address Google has not verified is not taken (no email, so sign-in stops).
              mapProfileToUser: async (profile: { email?: string; email_verified?: boolean; name?: string; given_name?: string }) => {
                if (!profile.email || profile.email_verified !== true) return { email: '' };
                return {
                  email: emailLookup(profile.email, options.secrets.emailHashKey),
                  emailEncrypted: await encryptEmail(profile.email, options.secrets.emailKey),
                  name: googleDisplayName(profile),
                  image: undefined,
                };
              },
            },
          },
        }
      : {}),
    account: {
      // Google's verified address finds an existing account (FR-AUTH-004: no link needed then).
      accountLinking: { enabled: true, trustedProviders: ['google'], allowDifferentEmails: false },
      updateAccountOnSignIn: false,
      modelName: 'auth_accounts',
      fields: {
        userId: 'user_id',
        accountId: 'account_id',
        providerId: 'provider_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        password: 'password_hash',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'auth_verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    emailAndPassword: {
      enabled: true,
      // Accounts are only made after the emailed code is confirmed (routes.ts), never directly.
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD.min,
      maxPasswordLength: PASSWORD.max,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    databaseHooks: {
      user: {
        create: {
          // FR-AUTH-006: a Google account is only made with a valid invitation link.
          before: async (user) => {
            const state = await googleState();
            if (!state) return { data: user };
            if (!state.invitation || !(await options.invitations.valid(state.invitation))) {
              throw new APIError('FORBIDDEN', { code: 'invitation_invalid', message: 'invitation_invalid' });
            }
            return { data: { ...user, language: state.language ?? null } };
          },
          // FR-AUTH-002: the new account joins the inviting group. A link revoked a moment ago
          // takes the account away again.
          after: async (user) => {
            const state = await googleState();
            if (!state?.invitation) return;
            if (!(await options.invitations.redeem(state.invitation, user.id))) {
              await deleteUser(options.db, user.id);
              throw new APIError('FORBIDDEN', { code: 'invitation_invalid', message: 'invitation_invalid' });
            }
          },
        },
        update: {
          // FR-ACC-008, NFR-SEC-017: a changed address is stored encrypted in the same statement as
          // its hash, so the two always belong together.
          before: async (user) => {
            if (user.email === undefined) return;
            const to = recipient.getStore();
            if (!to || emailLookup(to.email, options.secrets.emailHashKey) !== user.email) return false;
            return { data: { ...user, emailEncrypted: await encryptEmail(to.email, options.secrets.emailKey) } };
          },
        },
      },
      account: {
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
      // No address or browser is kept with a session (NFR-LOG-002).
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    advanced: {
      database: { generateId: 'uuid' },
      ipAddress: { disableIpTracking: true },
      cookiePrefix: 'or',
      useSecureCookies: options.secureCookies,
      // HttpOnly, and Lax so that opening the app from a link keeps you signed in; forged requests
      // are refused by the Origin check (NFR-SEC-008).
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: options.secureCookies, path: '/' },
    },
    plugins: [
      // FR-AUTH-008: passkeys, bound to the app's own address. Face ID or a code is always asked.
      passkey({
        rpID: origin.hostname,
        rpName: 'Leseringe',
        origin: origin.origin,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        advanced: { webAuthnChallengeCookie: 'passkey' },
        registration: {
          afterVerification: ({ verification }) => {
            const name = getAuthenticatorName(verification.registrationInfo?.aaguid);
            return name ? { name } : undefined;
          },
        },
        schema: {
          passkey: {
            modelName: 'passkeys',
            fields: {
              publicKey: 'public_key',
              userId: 'user_id',
              credentialID: 'credential_id',
              deviceType: 'device_type',
              backedUp: 'backed_up',
              createdAt: 'created_at',
            },
          },
        },
      }),
      emailOTP({
        otpLength: CODE.length,
        expiresIn: CODE.minutes * 60,
        allowedAttempts: CODE.attempts,
        storeOTP: 'hashed',
        disableSignUp: false,
        // FR-ACC-008: the code goes to the new address (account-routes.ts).
        changeEmail: { enabled: true },
        sendVerificationOTP: async ({ email, otp, type }) => {
          const to = recipient.getStore();
          // Only the route that asked for this code knows the address; it must match the hash.
          if (!to || emailLookup(to.email, options.secrets.emailHashKey) !== email) return;
          const template = type === 'forget-password' ? 'reset-code' : type === 'change-email' ? 'change-code' : 'sign-up-code';
          // Not awaited, so answers take the same time whether or not a mail is sent.
          void options.mailer
            .send(to.email, template, to.language, { code: otp, minutes: CODE.minutes })
            .catch((error: unknown) => options.log.error({ event: 'mail_error', ...errorFields(error) }));
        },
      }),
    ],
  });

  return {
    api: auth.api,
    context: () => auth.$context,
    /** Runs a request with the address its code goes to. */
    forRecipient: <T>(to: CodeRecipient, run: () => Promise<T>) => recipient.run(to, run),
    cookieName: `${options.secureCookies ? '__Secure-' : ''}or.session_token`,
    google: google !== undefined,
  };
}

export type Auth = ReturnType<typeof createAuth>;
