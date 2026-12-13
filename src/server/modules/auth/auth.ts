import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import { emailOTP } from 'better-auth/plugins/email-otp';
import type { Pool } from '../../core/db/pool.ts';
import { errorFields, type Logger } from '../../core/log.ts';
import type { Mailer } from '../mail/index.ts';
import { authDatabase } from './db/database.ts';
import { emailLookup } from './email.ts';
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
}

/** Codes: six digits, valid ten minutes, three tries, stored only hashed (FR-AUTH-001, NFR-SEC-007, NFR-SEC-016). */
export const CODE = { length: 6, minutes: 10, attempts: 3 } as const;

/** Whom a code is for. Set by the route that asks for a code, read where the mail is sent. */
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

  const auth = betterAuth({
    appName: 'Olympic Reading',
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
    account: {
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
      emailOTP({
        otpLength: CODE.length,
        expiresIn: CODE.minutes * 60,
        allowedAttempts: CODE.attempts,
        storeOTP: 'hashed',
        disableSignUp: false,
        sendVerificationOTP: async ({ email, otp, type }) => {
          const to = recipient.getStore();
          // Only the route that asked for this code knows the address; it must match the hash.
          if (!to || emailLookup(to.email, options.secrets.emailHashKey) !== email) return;
          const template = type === 'forget-password' ? 'reset-code' : 'sign-up-code';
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
    /** Runs a request for a code with the address the code goes to. */
    forRecipient: <T>(to: CodeRecipient, run: () => Promise<T>) => recipient.run(to, run),
    cookieName: `${options.secureCookies ? '__Secure-' : ''}or.session_token`,
  };
}

export type Auth = ReturnType<typeof createAuth>;
