import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { DEV_SECRETS } from '../../../../scripts/dev-secrets.ts';
import { buildApp } from '../../core/app.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { addMembership, createGroup, createInvitation, setMemberRole } from '../groups/index.ts';
import { APP_ADMIN, appRolesOf, createUser, grantAppRole } from './index.ts';
import { hashToken } from './db/session-tokens.ts';
import { decryptEmail, emailLookup } from './email.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let outbox: string;
let events: AuditEvent[];
let logLines: string[];
const apps: FastifyInstance[] = [];

/** A link to a group every test sign-up uses, unless a test passes its own (FR-AUTH-006). */
let invitation: string;
let invitingGroup: string;

beforeAll(async () => {
  database = await testDatabase();
  const founder = await createUser(database.pool, { displayName: 'Founder' });
  invitingGroup = (await createGroup(database.pool, { name: 'Readers', creatorId: founder.id })).group.id;
  invitation = (await createInvitation(database.pool, { groupId: invitingGroup })).token;
  outbox = mkdtempSync(join(tmpdir(), 'or-outbox-'));
});
afterAll(async () => {
  await Promise.all(apps.map((app) => app.close()));
  await database.drop();
  rmSync(outbox, { recursive: true, force: true });
});
beforeEach(() => {
  events = [];
  logLines = [];
});

async function newApp(cooldownSeconds = 120, authLines: string[] = []) {
  const yaml = [
    'modules:',
    '  mail:',
    '    enabled: true',
    '    transport: outbox',
    `    outboxDir: "${outbox.replaceAll('\\', '/')}"`,
    '  auth:',
    '    enabled: true',
    '    secureCookies: false',
    '    baseUrl: http://localhost',
    `    codeCooldownSeconds: ${String(cooldownSeconds)}`,
    ...authLines.map((line) => `    ${line}`),
    '  groups:',
    '    enabled: true',
  ].join('\n');
  const app = await buildApp({
    ...testOptions(),
    db: database.pool,
    config: parseConfig(yaml, registry),
    registry,
    version: '1.0.0-abcdef0',
    audit: { record: async (event) => void events.push(event) },
    logger: createLogger((line) => logLines.push(line)),
  });
  apps.push(app);
  return app;
}

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  template: string;
  language: string;
}

/** Waits for the next mail to an address (mails are sent without waiting) and removes it. */
async function nextMail(to: string): Promise<Mail> {
  for (let i = 0; i < 100; i++) {
    for (const file of readdirSync(outbox)) {
      const mail = JSON.parse(readFileSync(join(outbox, file), 'utf8')) as Mail;
      if (mail.to === to) {
        rmSync(join(outbox, file));
        return mail;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No mail to ${to}`);
}

const codeOf = (mail: Mail) => /\b(\d{6})\b/.exec(mail.text)?.[1] ?? '';

/** Posts to /api/auth; sign-up requests get the shared invitation unless they bring one. */
function post(app: FastifyInstance, url: string, payload: object, cookie?: string) {
  const body = url.startsWith('/sign-up') && !('invitation' in payload) ? { ...payload, invitation } : payload;
  return app.inject({ method: 'POST', url: `/api/auth${url}`, headers: { ...sameOrigin, ...(cookie ? { cookie } : {}) }, payload: body });
}

/** The session cookie a response sets, as a Cookie header value. */
function cookieOf(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const all = (Array.isArray(header) ? header : [header]).filter((h): h is string => typeof h === 'string');
  const session = all.find((h) => h.startsWith('or.session_token='));
  if (!session) throw new Error('No session cookie');
  return session.split(';')[0] ?? '';
}

async function session(app: FastifyInstance, cookie?: string) {
  return (await app.inject({ method: 'GET', url: '/api/auth/session', headers: cookie ? { cookie } : {} })).json<{
    user: { id: string; displayName: string; language: string | null } | null;
  }>();
}

const PASSWORD = 'correct horse battery staple';
let counter = 0;
const newEmail = () => `Reader.${String(++counter)}@Example.org`;

/** Signs a new person up and returns their address and session cookie. */
async function signUp(app: FastifyInstance, options: { email?: string; language?: string; name?: string; invitation?: string } = {}) {
  const email = options.email ?? newEmail();
  const language = options.language ?? 'en';
  const link = options.invitation ? { invitation: options.invitation } : {};
  expect((await post(app, '/sign-up/code', { email, language, ...link })).statusCode).toBe(202);
  const code = codeOf(await nextMail(email.toLowerCase()));
  const response = await post(app, '/sign-up', { email, code, displayName: options.name ?? 'Anna', password: PASSWORD, language, ...link });
  expect(response.statusCode).toBe(201);
  return { email, cookie: cookieOf(response), user: response.json<{ user: { id: string } }>().user };
}

describe('FR-AUTH-001, FR-AUTH-002: sign-up with email, display name and password, confirmed by a code', () => {
  it('sends a code in the chosen language, and creates the account only with it', async () => {
    const app = await newApp();
    const email = newEmail();
    expect((await post(app, '/sign-up/code', { email, language: 'de' })).json()).toEqual({ status: 'sent', retryAfter: 120 });
    const mail = await nextMail(email.toLowerCase());
    const code = codeOf(mail);
    expect(mail).toMatchObject({ template: 'sign-up-code', language: 'de' });
    expect(mail.subject).toBe(`${code} ist dein Code für Leseringe`);
    expect(mail.html).toContain(`>${code}</p>`);

    // Nothing is stored about the person before the code is confirmed.
    expect((await database.pool.query('SELECT 1 FROM users WHERE email_lookup = $1', [emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY)])).rowCount).toBe(0);

    const wrong = await post(app, '/sign-up', { email, code: code === '000000' ? '111111' : '000000', displayName: 'Anna', password: PASSWORD, language: 'de' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toEqual({ error: 'invalid_code' });

    const done = await post(app, '/sign-up', { email, code, displayName: '  Anna\u{202E} ', password: PASSWORD, language: 'de' });
    expect(done.statusCode).toBe(201);
    const cookie = cookieOf(done);
    expect(await session(app, cookie)).toMatchObject({ user: { displayName: 'Anna', language: 'de' } });
  });

  it('rejects a reused code', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    expect((await post(app, '/sign-up', { email, code, displayName: 'A', password: PASSWORD, language: 'en' })).statusCode).toBe(201);
    expect((await post(app, '/sign-up', { email, code, displayName: 'B', password: `${PASSWORD}!`, language: 'en' })).statusCode).toBe(400);
  });

  it('rejects an expired code', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    await database.pool.query("UPDATE auth_verifications SET expires_at = now() - interval '1 second'");
    expect((await post(app, '/sign-up', { email, code, displayName: 'A', password: PASSWORD, language: 'en' })).statusCode).toBe(400);
  });

  it('allows three tries per code (NFR-SEC-007)', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) await post(app, '/sign-up', { email, code: wrong, displayName: 'A', password: PASSWORD, language: 'en' });
    expect((await post(app, '/sign-up', { email, code, displayName: 'A', password: PASSWORD, language: 'en' })).statusCode).toBe(400);
  });

  it('answers the same for an address that has an account, and tells only its owner by mail', async () => {
    // No waiting time here: the account was just made with a code to the same address.
    const app = await newApp(0);
    const { email } = await signUp(app, { language: 'de' });
    const fresh = await post(app, '/sign-up/code', { email: newEmail(), language: 'en' });
    const response = await post(app, '/sign-up/code', { email, language: 'en' });
    expect([response.statusCode, response.body]).toEqual([fresh.statusCode, fresh.body]);
    const mail = await nextMail(email.toLowerCase());
    // No code, and in the account's own language.
    expect(mail).toMatchObject({ template: 'account-exists', language: 'de', subject: 'Du hast schon ein Konto bei Leseringe' });
    expect(mail.text).not.toMatch(/\b\d{6}\b/);
    expect(mail.text).toContain('Passwort vergessen?');
  });

  it('refuses weak passwords and bad input before using the code', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    expect((await post(app, '/sign-up', { email, code, displayName: 'A', password: 'short', language: 'en' })).statusCode).toBe(400);
    expect((await post(app, '/sign-up', { email, code, displayName: ' ', password: PASSWORD, language: 'en' })).statusCode).toBe(400);
    expect((await post(app, '/sign-up/code', { email: 'not an address', language: 'en' })).statusCode).toBe(400);
    // The code still works: invalid input never reached it.
    expect((await post(app, '/sign-up', { email, code, displayName: 'A', password: PASSWORD, language: 'en' })).statusCode).toBe(201);
  });

});

describe('FR-AUTH-006: an account only through a valid invitation link', () => {
  const refused = [403, { error: 'invitation_invalid' }];

  it('refuses sign-up without a link, with an unknown, a revoked or an expired one', async () => {
    const app = await newApp(0);
    const revoked = await createInvitation(database.pool, { groupId: invitingGroup });
    await database.pool.query('UPDATE invitations SET revoked_at = now() WHERE id = $1', [revoked.id]);
    const expired = await createInvitation(database.pool, { groupId: invitingGroup });
    await database.pool.query("UPDATE invitations SET expires_at = now() - interval '1 second' WHERE id = $1", [expired.id]);
    expect((await post(app, '/sign-up/code', { email: newEmail(), language: 'en', invitation: undefined })).statusCode).toBe(400);
    for (const token of ['A'.repeat(43), revoked.token, expired.token]) {
      const response = await post(app, '/sign-up/code', { email: newEmail(), language: 'en', invitation: token });
      expect([response.statusCode, response.json()]).toEqual(refused);
    }
  });

  it('makes the new account a member of the inviting group (FR-AUTH-002)', async () => {
    const app = await newApp(0);
    const { user } = await signUp(app);
    const membership = await database.pool.query<{ role: string; joined_via: string }>('SELECT role, joined_via FROM memberships WHERE group_id = $1 AND user_id = $2', [invitingGroup, user.id]);
    expect(membership.rows).toEqual([{ role: 'member', joined_via: 'link' }]);
  });

  it('creates no account when the link is revoked between code and sign-up', async () => {
    const app = await newApp(0);
    const link = await createInvitation(database.pool, { groupId: invitingGroup });
    const email = newEmail();
    expect((await post(app, '/sign-up/code', { email, language: 'en', invitation: link.token })).statusCode).toBe(202);
    const code = codeOf(await nextMail(email.toLowerCase()));
    await database.pool.query('UPDATE invitations SET revoked_at = now() WHERE id = $1', [link.id]);
    const response = await post(app, '/sign-up', { email, code, displayName: 'Late', password: PASSWORD, language: 'en', invitation: link.token });
    expect([response.statusCode, response.json()]).toEqual(refused);
    expect((await database.pool.query('SELECT 1 FROM users WHERE email_lookup = $1', [`${emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY)}@hash.invalid`])).rowCount).toBe(0);
  });

  it("makes the first admin's one-use link's user app admin, once (FR-RBAC-003)", async () => {
    const app = await newApp(0);
    const admin = await createInvitation(database.pool, { grantsAppAdmin: true, maxUses: 1 });
    const { user } = await signUp(app, { invitation: admin.token });
    expect(await appRolesOf(database.pool, user.id)).toEqual(['app_admin']);
    const again = await post(app, '/sign-up/code', { email: newEmail(), language: 'en', invitation: admin.token });
    expect([again.statusCode, again.json()]).toEqual(refused);
  });
});

describe('sign-in and sign-out', () => {
  it('signs in with the right password only, answering alike for unknown addresses', async () => {
    const app = await newApp();
    const { email } = await signUp(app);
    const wrong = await post(app, '/sign-in', { email, password: 'wrong password!' });
    const unknown = await post(app, '/sign-in', { email: newEmail(), password: PASSWORD });
    expect([wrong.statusCode, wrong.body]).toEqual([401, '{"error":"invalid_credentials"}']);
    expect([unknown.statusCode, unknown.body]).toEqual([401, '{"error":"invalid_credentials"}']);
    const right = await post(app, '/sign-in', { email: email.toUpperCase(), password: PASSWORD });
    expect(right.statusCode).toBe(200);
    expect((await session(app, cookieOf(right))).user?.displayName).toBe('Anna');
  });

  it('sets an HttpOnly, SameSite cookie', async () => {
    const app = await newApp();
    const { email } = await signUp(app);
    const header = String((await post(app, '/sign-in', { email, password: PASSWORD })).headers['set-cookie']);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
  });

  it('FR-ACC-002: ends the session on the server on sign-out', async () => {
    const app = await newApp();
    const { cookie } = await signUp(app);
    expect((await post(app, '/sign-out', {}, cookie)).statusCode).toBe(200);
    expect((await session(app, cookie)).user).toBeNull();
    expect((await post(app, '/sign-out', {}, cookie)).statusCode).toBe(401);
  });

  it('records sign-ins in the audit log with the random user ID', async () => {
    const app = await newApp();
    const { email, user } = await signUp(app);
    events = [];
    await post(app, '/sign-in', { email, password: 'wrong password!' });
    await post(app, '/sign-in', { email, password: PASSWORD });
    expect(events.map((e) => [e.action, e.result, e.actorId])).toEqual([
      ['auth.sign_in', 'denied', null],
      ['auth.sign_in', 'allowed', user.id],
    ]);
  });
});

describe('FR-AUTH-010: signed in for months on a used device', () => {
  it('still opens without signing in after 30 days away, and extends the session', async () => {
    const app = await newApp();
    const { cookie, user } = await signUp(app);
    const days = async () =>
      Number((await database.pool.query<{ d: string }>('SELECT extract(epoch FROM expires_at - now()) / 86400 AS d FROM sessions WHERE user_id = $1', [user.id])).rows[0]?.d);
    expect(await days()).toBeGreaterThan(179);
    await database.pool.query("UPDATE sessions SET expires_at = expires_at - interval '31 days', updated_at = updated_at - interval '31 days' WHERE user_id = $1", [user.id]);
    expect((await session(app, cookie)).user?.id).toBe(user.id);
    expect(await days()).toBeGreaterThan(179);
  });
});

describe('FR-AUTH-007: password reset with an emailed code', () => {
  it('answers the same whether or not the address has an account', async () => {
    const app = await newApp();
    const { email } = await signUp(app);
    const known = await post(app, '/reset/code', { email, language: 'en' });
    const unknown = await post(app, '/reset/code', { email: newEmail(), language: 'en' });
    expect([known.statusCode, known.body]).toEqual([unknown.statusCode, unknown.body]);
    expect((await nextMail(email.toLowerCase())).template).toBe('reset-code');
  });

  it('sets the new password, signs in, and ends all other sessions', async () => {
    const app = await newApp();
    const { email, cookie: oldSession } = await signUp(app);
    await post(app, '/reset/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const newPassword = 'a new and long passphrase';
    expect((await post(app, '/reset', { email, code: code === '000000' ? '111111' : '000000', password: newPassword })).statusCode).toBe(400);
    const done = await post(app, '/reset', { email, code, password: newPassword });
    expect(done.statusCode).toBe(200);
    expect((await session(app, cookieOf(done))).user).not.toBeNull();
    expect((await session(app, oldSession)).user).toBeNull();
    expect((await post(app, '/sign-in', { email, password: PASSWORD })).statusCode).toBe(401);
    expect((await post(app, '/sign-in', { email, password: newPassword })).statusCode).toBe(200);
    expect((await post(app, '/reset', { email, code, password: 'yet another passphrase' })).statusCode).toBe(400);
  });
});

describe('NFR-I18N-002: the language is saved per user', () => {
  it('keeps the choice with the account', async () => {
    const app = await newApp();
    const { cookie } = await signUp(app, { language: 'en' });
    const response = await app.inject({ method: 'PUT', url: '/api/auth/language', headers: { ...sameOrigin, cookie }, payload: { language: 'de' } });
    expect(response.statusCode).toBe(200);
    expect((await session(app, cookie)).user?.language).toBe('de');
  });
});

describe('what is stored', () => {
  async function everything(): Promise<string> {
    const queries = [
      'SELECT row_to_json(x)::text AS j FROM users x',
      'SELECT row_to_json(x)::text AS j FROM sessions x',
      'SELECT row_to_json(x)::text AS j FROM auth_accounts x',
      'SELECT row_to_json(x)::text AS j FROM auth_verifications x',
      'SELECT row_to_json(x)::text AS j FROM audit_events x',
    ];
    const rows = await Promise.all(queries.map(async (sql) => (await database.pool.query(sql)).rows));
    return rows.flat().map((r: { j: string }) => r.j).join('\n');
  }

  it('FR-AUTH-003: passwords only as Argon2id hashes', async () => {
    const app = await newApp();
    const { user } = await signUp(app);
    const stored = (await database.pool.query<{ password_hash: string }>('SELECT password_hash FROM auth_accounts WHERE user_id = $1', [user.id])).rows[0];
    expect(stored?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await everything()).not.toContain(PASSWORD);
  });

  it('NFR-SEC-016: session tokens and codes only as hashes', async () => {
    const app = await newApp();
    const { cookie, user } = await signUp(app);
    const token = decodeURIComponent(cookie.split('=')[1] ?? '').split('.')[0] ?? '';
    expect(token.length).toBeGreaterThanOrEqual(32);
    const rows = (await database.pool.query<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = $1', [user.id])).rows;
    expect(rows.map((r) => r.token_hash)).toEqual([hashToken(token)]);
    expect(await everything()).not.toContain(token);

    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    expect(await everything()).not.toMatch(new RegExp(`(?<![0-9a-f])${code}(?![0-9a-f])`));
  });

  it('NFR-SEC-016: a raw token cannot be written as a session', async () => {
    const { user } = await signUp(await newApp());
    await expect(
      database.pool.query("INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (gen_random_uuid(), $1, 'abcdefghijklmnopqrstuvwxyz012345', now())", [user.id]),
    ).rejects.toThrow(/check constraint/);
  });

  it('NFR-SEC-017: the address only encrypted, found by a keyed hash', async () => {
    const app = await newApp();
    const { email, user } = await signUp(app);
    const row = (
      await database.pool.query<{ email_lookup: string; email_encrypted: string }>('SELECT email_lookup, email_encrypted FROM users WHERE id = $1', [user.id])
    ).rows[0];
    expect(row?.email_lookup).toBe(emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY));
    expect(await decryptEmail(row?.email_encrypted ?? '', DEV_SECRETS.EMAIL_KEY)).toBe(email.toLowerCase());
    const all = (await everything()).toLowerCase();
    expect(all).not.toContain(email.toLowerCase());
    expect(all).not.toContain(email.toLowerCase().split('@')[0]);
  });

  it('NFR-LOG-002: logs contain no address, password, code or token', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const done = await post(app, '/sign-up', { email, code, displayName: 'Ludwig', password: PASSWORD, language: 'en' });
    const token = decodeURIComponent(cookieOf(done).split('=')[1] ?? '');
    const log = logLines.join('\n').toLowerCase();
    expect(logLines.length).toBeGreaterThan(1);
    for (const secret of [email.toLowerCase(), 'reader', PASSWORD, code, token.toLowerCase(), 'ludwig']) expect(log).not.toContain(secret);
  });
});

describe('NFR-SEC-007: a new code for the same address only after 120 seconds', () => {
  it('refuses another code too soon, saying how long to wait', async () => {
    const app = await newApp();
    const email = newEmail();
    expect((await post(app, '/sign-up/code', { email, language: 'en' })).statusCode).toBe(202);
    const again = await post(app, '/sign-up/code', { email, language: 'en' });
    expect(again.statusCode).toBe(429);
    expect(again.json()).toMatchObject({ error: 'wait' });
    expect(again.json<{ retryAfter: number }>().retryAfter).toBeGreaterThan(110);
    expect(again.headers['retry-after']).toBe(String(again.json<{ retryAfter: number }>().retryAfter));
    // Another address, or another purpose, is not affected.
    expect((await post(app, '/sign-up/code', { email: newEmail(), language: 'en' })).statusCode).toBe(202);
    expect((await post(app, '/reset/code', { email, language: 'en' })).statusCode).toBe(202);
  });

  it('waits alike whether or not the address has an account', async () => {
    const app = await newApp();
    const { email } = await signUp(app);
    const unknown = newEmail();
    for (const address of [email, unknown]) await post(app, '/reset/code', { email: address, language: 'en' });
    const known = await post(app, '/reset/code', { email, language: 'en' });
    const other = await post(app, '/reset/code', { email: unknown, language: 'en' });
    expect([known.statusCode, known.json<{ error: string }>().error]).toEqual([other.statusCode, other.json<{ error: string }>().error]);
  });
});

describe('NFR-SEC-007: requests for codes are rate limited per address', () => {
  it('refuses the sixth request within 15 minutes', async () => {
    const app = await newApp();
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await post(app, '/reset/code', { email: newEmail(), language: 'en' })).statusCode);
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
  });
});

describe('FR-AUTH-008: sign-up without a password, for a passkey', () => {
  it('makes the account without a password; signing in with one is refused', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const done = await post(app, '/sign-up', { email, code, displayName: 'Pia', language: 'en' });
    expect(done.statusCode).toBe(201);
    const { id } = done.json<{ user: { id: string } }>().user;
    expect((await database.pool.query('SELECT 1 FROM auth_accounts WHERE user_id = $1', [id])).rowCount).toBe(0);
    expect((await post(app, '/sign-in', { email, password: PASSWORD })).statusCode).toBe(401);
  });
});

describe('FR-AUTH-008: passkeys', () => {
  it('gives options for a new passkey only when signed in, named with the address and name', async () => {
    const app = await newApp();
    expect((await post(app, '/passkey/register/options', {})).statusCode).toBe(401);
    const { cookie, email } = await signUp(app, { name: 'Pia' });
    const response = await post(app, '/passkey/register/options', {}, cookie);
    expect(response.statusCode).toBe(200);
    const options = response.json<{ rp: { id: string; name: string }; user: { name: string; displayName: string }; authenticatorSelection: object }>();
    expect(options.rp).toEqual({ id: 'localhost', name: 'Leseringe' });
    expect(options.user).toMatchObject({ name: email.toLowerCase(), displayName: 'Pia' });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    expect(String(response.headers['set-cookie'])).toContain('or.passkey=');
  });

  it('offers sign-in without an address, and refuses a forged answer', async () => {
    const app = await newApp();
    const options = await post(app, '/passkey/sign-in/options', {});
    expect(options.statusCode).toBe(200);
    const offered = options.json<{ challenge: string; rpId: string; allowCredentials?: unknown[] }>();
    expect(offered.rpId).toBe('localhost');
    expect(offered.allowCredentials ?? []).toEqual([]);
    const challenge = String(options.headers['set-cookie']).split(';')[0] ?? '';
    const forged = {
      id: 'AAAA',
      rawId: 'AAAA',
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: 'AAAA', authenticatorData: 'AAAA', signature: 'AAAA' },
    };
    const answer = await post(app, '/passkey/sign-in', { response: forged }, challenge);
    expect(answer.statusCode).toBe(401);
    expect(answer.headers['set-cookie'] ?? '').not.toContain('session_token=');
    // NFR-SEC-002: anything not in the schema is refused.
    expect((await post(app, '/passkey/sign-in', { response: { ...forged, extra: 1 } }, challenge)).statusCode).toBe(400);
  });

  it('removes passkeys with the account', async () => {
    const { rows } = await database.pool.query<{ confdeltype: string }>(
      "SELECT confdeltype FROM pg_constraint WHERE conrelid = 'passkeys'::regclass AND contype = 'f'",
    );
    expect(rows.map((r) => r.confdeltype)).toEqual(['c']);
  });
});

describe('FR-AUTH-004: sign-in with Google', () => {
  const CLIENT_ID = '123456789-abcdefghijklmnop.apps.googleusercontent.com';
  /** Who Google says signed in, for the next code exchange. */
  let profile: Record<string, unknown>;
  let googleSub = 0;

  /** An ID token as Google's token endpoint returns it (read, not verified, after the exchange). */
  const idToken = (claims: Record<string, unknown>) =>
    [{ alg: 'RS256', typ: 'JWT' }, { iss: 'https://accounts.google.com', aud: CLIENT_ID, ...claims }, 'signature']
      .map((part) => Buffer.from(typeof part === 'string' ? part : JSON.stringify(part)).toString('base64url'))
      .join('.');

  beforeAll(() => {
    process.env['GOOGLE_CLIENT_SECRET'] = 'test-google-client-secret-0001';
  });
  beforeEach(() => {
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith('https://oauth2.googleapis.com/token')) return realFetch(input, init);
      return Response.json({ access_token: 'google-access', id_token: idToken(profile), expires_in: 3600, token_type: 'Bearer', scope: 'openid email profile' });
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(() => {
    delete process.env['GOOGLE_CLIENT_SECRET'];
  });

  const googleApp = () => newApp(120, ['google:', `  clientId: ${CLIENT_ID}`]);
  const googleUser = (email: string, extra: Record<string, unknown> = {}) => {
    profile = { sub: String(++googleSub), email: email.toLowerCase(), email_verified: true, name: 'Gina Google', ...extra };
  };

  /** Starts at the app, "comes back" from Google with a code, and returns where it ends. */
  async function viaGoogle(app: FastifyInstance, body: object, meanwhile?: () => Promise<unknown>) {
    const start = await post(app, '/google', { language: 'de', ...body });
    if (start.statusCode !== 200) return { start, location: '', cookie: '' };
    await meanwhile?.();
    const url = new URL(start.json<{ url: string }>().url);
    const stateCookies = [start.headers['set-cookie']].flat().filter((h): h is string => typeof h === 'string').map((h) => h.split(';')[0]);
    const back = await app.inject({
      method: 'GET',
      url: `/api/auth/callback/google?code=abc&state=${encodeURIComponent(url.searchParams.get('state') ?? '')}&scope=email%20profile&authuser=0&prompt=consent`,
      headers: { cookie: stateCookies.join('; ') },
    });
    const set = [back.headers['set-cookie']].flat().filter((h): h is string => typeof h === 'string');
    const session = set.find((h) => h.startsWith('or.session_token='))?.split(';')[0] ?? '';
    return { start, url, back, location: String(back.headers['location']), cookie: session };
  }

  it('is offered only when the app has a Google client', async () => {
    const plain = await newApp();
    expect((await session(plain)) as object).toMatchObject({ google: false });
    expect((await post(plain, '/google', { language: 'en' })).statusCode).toBe(404);
    const app = await googleApp();
    expect((await session(app)) as object).toMatchObject({ google: true });
  });

  it('sends the browser to Google with this app as the way back', async () => {
    const app = await googleApp();
    const start = await post(app, '/google', { language: 'en', invitation });
    const url = new URL(start.json<{ url: string }>().url);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost/api/auth/callback/google');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBeTruthy();
  });

  it('FR-AUTH-006: makes a new account only with a valid link, which joins the group', async () => {
    const app = await googleApp();
    const email = newEmail();
    googleUser(email);
    const without = await viaGoogle(app, {});
    expect(without.location).toBe('/?error=signup_disabled');
    expect(without.cookie).toBe('');
    expect((await database.pool.query('SELECT 1 FROM users WHERE email_lookup = $1', [emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY)])).rowCount).toBe(0);
    expect((await post(app, '/google', { language: 'de', invitation: 'A'.repeat(43) })).statusCode).toBe(403);

    const joined = await viaGoogle(app, { invitation });
    expect(joined.location).toBe('/group?joined=1');
    const me = await session(app, joined.cookie);
    expect(me.user).toMatchObject({ displayName: 'Gina Google', language: 'de' });
    const id = me.user?.id ?? '';
    const member = await database.pool.query('SELECT 1 FROM memberships WHERE group_id = $1 AND user_id = $2', [invitingGroup, id]);
    expect(member.rowCount).toBe(1);

    // NFR-SEC-017: the address only encrypted and as a keyed hash; FR-AUTH-004: no Google tokens.
    const row = (await database.pool.query<{ email_lookup: string; email_encrypted: string; image: string | null }>('SELECT * FROM users WHERE id = $1', [id])).rows[0];
    expect(row?.email_lookup).toBe(emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY));
    expect(await decryptEmail(row?.email_encrypted ?? '', DEV_SECRETS.EMAIL_KEY)).toBe(email.toLowerCase());
    expect(row?.image).toBeNull();
    const account = (await database.pool.query('SELECT access_token, refresh_token, id_token FROM auth_accounts WHERE user_id = $1', [id])).rows[0];
    expect(account).toEqual({ access_token: null, refresh_token: null, id_token: null });
  });

  it('lets someone with an account sign in without a link, also one made with a password', async () => {
    const app = await googleApp();
    const { email, user } = await signUp(app);
    googleUser(email);
    const back = await viaGoogle(app, {});
    expect(back.location).toBe('/group');
    expect((await session(app, back.cookie)).user?.id).toBe(user.id);
    // Again, now by the linked Google account.
    const again = await viaGoogle(app, {});
    expect((await session(app, again.cookie)).user).toMatchObject({ id: user.id, displayName: 'Anna' });
  });

  it('FR-ACC-008: a linked Google account keeps working after the address is changed', async () => {
    const app = await googleApp();
    const { email, cookie, user } = await signUp(app);
    googleUser(email);
    await viaGoogle(app, {});
    const next = newEmail();
    expect((await post(app, '/email/code', { email: next }, cookie)).statusCode).toBe(202);
    expect((await post(app, '/email', { email: next, code: codeOf(await nextMail(next.toLowerCase())) }, cookie)).statusCode).toBe(200);
    expect((await session(app, (await viaGoogle(app, {})).cookie)).user?.id).toBe(user.id);
    const row = (await database.pool.query<{ email_lookup: string }>('SELECT email_lookup FROM users WHERE id = $1', [user.id])).rows[0];
    expect(row?.email_lookup).toBe(emailLookup(next, DEV_SECRETS.EMAIL_HASH_KEY));
  });

  it('creates no account when the link is revoked before Google answers', async () => {
    const app = await googleApp();
    const email = newEmail();
    googleUser(email);
    const link = await createInvitation(database.pool, { groupId: invitingGroup });
    const back = await viaGoogle(app, { invitation: link.token }, () => database.pool.query('UPDATE invitations SET revoked_at = now() WHERE id = $1', [link.id]));
    expect(back.location).toMatch(/^\/\?error=invitation_invalid(&|$)/);
    expect((await database.pool.query('SELECT 1 FROM users WHERE email_lookup = $1', [emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY)])).rowCount).toBe(0);
  });

  it('refuses an address Google has not verified, and a forged return', async () => {
    const app = await googleApp();
    googleUser(newEmail(), { email_verified: false });
    const unverified = await viaGoogle(app, { invitation });
    expect(unverified.location).toMatch(/^\/\?error=/);
    expect(unverified.cookie).toBe('');

    const forged = await app.inject({ method: 'GET', url: '/api/auth/callback/google?code=abc&state=made-up' });
    expect(String(forged.headers['location'])).toMatch(/^\/\?error=/);
  });

  it('keeps names Google gives to what the app allows', async () => {
    const app = await googleApp();
    const email = newEmail();
    googleUser(email, { name: `  ${'Ö'.repeat(50)}\u{202E}` });
    const back = await viaGoogle(app, { invitation });
    expect((await session(app, back.cookie)).user?.displayName).toBe('Ö'.repeat(40));
  });
});

describe('account settings (T21)', () => {
  const call = (app: FastifyInstance, method: 'GET' | 'PUT' | 'DELETE', url: string, cookie?: string, payload?: object) =>
    app.inject({ method, url: `/api/auth${url}`, headers: { ...sameOrigin, ...(cookie ? { cookie } : {}) }, ...(payload ? { payload } : {}) });
  type Account = { email: string; displayName: string; password: boolean; google: boolean; passkeys: { id: string; name: string | null }[] };
  const account = async (app: FastifyInstance, cookie: string) => (await call(app, 'GET', '/account', cookie)).json<Account>();
  /** A passkey row as the plugin stores it (the browser part is tested in e2e/passkeys.spec.ts). */
  async function passkeyFor(userId: string, name = 'iCloud Keychain'): Promise<string> {
    const { rows } = await database.pool.query<{ id: string }>(
      `INSERT INTO passkeys (user_id, name, public_key, credential_id, counter, device_type, backed_up)
       VALUES ($1, $2, 'pk', gen_random_uuid()::text, 0, 'multiDevice', true) RETURNING id`,
      [userId, name],
    );
    return rows[0]?.id ?? '';
  }

  it('shows the own address, name and ways to sign in, only to the signed-in user', async () => {
    const app = await newApp();
    expect((await call(app, 'GET', '/account')).statusCode).toBe(401);
    const { cookie, email, user } = await signUp(app, { name: 'Ida' });
    await passkeyFor(user.id);
    expect(await account(app, cookie)).toMatchObject({ email: email.toLowerCase(), displayName: 'Ida', password: true, google: false, passkeys: [{ name: 'iCloud Keychain' }] });
  });

  it('FR-ACC-003: changes the display name, cleaned, 1 to 40 characters', async () => {
    const app = await newApp();
    const { cookie } = await signUp(app, { name: 'Ida' });
    const changed = await call(app, 'PUT', '/display-name', cookie, { displayName: '  Ida\u{202E} Maria ' });
    expect(changed.json()).toMatchObject({ user: { displayName: 'Ida Maria' } });
    expect((await session(app, cookie)).user?.displayName).toBe('Ida Maria');
    expect((await call(app, 'PUT', '/display-name', cookie, { displayName: ' \u{200B} ' })).statusCode).toBe(400);
    expect((await call(app, 'PUT', '/display-name', cookie, { displayName: 'x'.repeat(41) })).statusCode).toBe(400);
    expect((await call(app, 'PUT', '/display-name', undefined, { displayName: 'Eve' })).statusCode).toBe(401);
  });

  it('FR-ACC-004: changes the password only with the current one, and signs out other sessions', async () => {
    const app = await newApp();
    const { cookie, email } = await signUp(app);
    const other = cookieOf(await post(app, '/sign-in', { email, password: PASSWORD }));
    const newPassword = 'another long passphrase';
    const wrong = await post(app, '/password', { currentPassword: 'not the password', newPassword }, cookie);
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toEqual({ error: 'invalid_credentials' });
    expect((await post(app, '/password', { currentPassword: PASSWORD, newPassword: 'short' }, cookie)).statusCode).toBe(400);

    const changed = await post(app, '/password', { currentPassword: PASSWORD, newPassword }, cookie);
    expect(changed.statusCode).toBe(200);
    // This device goes on with a renewed session; the other one is signed out.
    expect((await session(app, cookieOf(changed))).user).not.toBeNull();
    expect((await session(app, other)).user).toBeNull();
    expect((await post(app, '/sign-in', { email, password: PASSWORD })).statusCode).toBe(401);
    expect((await post(app, '/sign-in', { email, password: newPassword })).statusCode).toBe(200);
  });

  it('FR-ACC-004: someone without a password is told to use "Forgot password?"', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const cookie = cookieOf(await post(app, '/sign-up', { email, code, displayName: 'Pia', language: 'en' }));
    const response = await post(app, '/password', { currentPassword: 'anything', newPassword: 'another long passphrase' }, cookie);
    expect(response.json()).toEqual({ error: 'no_password' });
  });

  it('FR-ACC-005: removes own passkeys, never the last way to sign in, never other people\'s', async () => {
    const app = await newApp();
    const email = newEmail();
    await post(app, '/sign-up/code', { email, language: 'en' });
    const code = codeOf(await nextMail(email.toLowerCase()));
    const created = await post(app, '/sign-up', { email, code, displayName: 'Pia', language: 'en' });
    const cookie = cookieOf(created);
    const userId = created.json<{ user: { id: string } }>().user.id;
    const first = await passkeyFor(userId, 'iPhone');
    const second = await passkeyFor(userId, 'iPad');

    const stranger = await signUp(app);
    expect((await call(app, 'DELETE', `/passkeys/${first}`, stranger.cookie)).statusCode).toBe(404);

    expect((await call(app, 'DELETE', `/passkeys/${first}`, cookie)).statusCode).toBe(200);
    expect((await account(app, cookie)).passkeys.map((p) => p.name)).toEqual(['iPad']);
    const last = await call(app, 'DELETE', `/passkeys/${second}`, cookie);
    expect(last.statusCode).toBe(409);
    expect(last.json()).toEqual({ error: 'last_method' });

    // With a password, the last passkey can go.
    const withPassword = await signUp(app);
    const own = await passkeyFor(withPassword.user.id);
    expect((await call(app, 'DELETE', `/passkeys/${own}`, withPassword.cookie)).statusCode).toBe(200);
    expect((await database.pool.query('SELECT 1 FROM passkeys WHERE id = $1', [own])).rowCount).toBe(0);
  });
});

describe('FR-ACC-008: changing one\'s email address', () => {
  const stored = async (id: string) => {
    const row = (await database.pool.query<{ email_lookup: string; email_encrypted: string }>('SELECT email_lookup, email_encrypted FROM users WHERE id = $1', [id])).rows[0];
    return { lookup: row?.email_lookup, email: await decryptEmail(row?.email_encrypted ?? '', DEV_SECRETS.EMAIL_KEY) };
  };
  const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');

  it('changes it only with the code sent to the new address, and tells both addresses', async () => {
    const app = await newApp();
    const { email, cookie, user } = await signUp(app, { language: 'de' });
    const next = newEmail();
    expect((await post(app, '/email/code', { email: next }, cookie)).statusCode).toBe(202);
    const mail = await nextMail(next.toLowerCase());
    expect([mail.template, mail.language]).toEqual(['change-code', 'de']);
    const code = codeOf(mail);

    // Until confirmed, the old address stays.
    expect((await post(app, '/email', { email: next, code: wrongFor(code) }, cookie)).json()).toEqual({ error: 'invalid_code' });
    expect(await stored(user.id)).toEqual({ lookup: emailLookup(email, DEV_SECRETS.EMAIL_HASH_KEY), email: email.toLowerCase() });

    const changed = await post(app, '/email', { email: next, code }, cookie);
    expect([changed.statusCode, changed.json()]).toEqual([200, { email: next.toLowerCase() }]);
    // NFR-SEC-017: the hash and the encrypted address are both the new one's.
    expect(await stored(user.id)).toEqual({ lookup: emailLookup(next, DEV_SECRETS.EMAIL_HASH_KEY), email: next.toLowerCase() });
    expect((await nextMail(email.toLowerCase())).template).toBe('email-changed');
    expect((await nextMail(next.toLowerCase())).template).toBe('email-changed');

    expect((await session(app, cookieOf(changed))).user?.id).toBe(user.id);
    expect((await post(app, '/sign-in', { email, password: PASSWORD })).statusCode).toBe(401);
    expect((await post(app, '/sign-in', { email: next, password: PASSWORD })).statusCode).toBe(200);
    // The code works once.
    expect((await post(app, '/email', { email: next, code }, cookie)).statusCode).toBe(400);
    // NFR-LOG-002: neither address nor code is logged.
    const logged = `${logLines.join('\n')}${JSON.stringify(events)}`.toLowerCase();
    for (const secret of [email.toLowerCase(), next.toLowerCase(), code]) expect(logged).not.toContain(secret);
    expect(events.some((e) => e.action === 'auth.email_changed' && e.actorId === user.id)).toBe(true);
  });

  it('answers the same for an address with an account, sends it nothing, and leaves both accounts alone', async () => {
    const app = await newApp();
    const taken = await signUp(app);
    const { email, cookie, user } = await signUp(app);
    const free = await post(app, '/email/code', { email: newEmail() }, cookie);
    const refused = await post(app, '/email/code', { email: taken.email }, cookie);
    expect([refused.statusCode, refused.json()]).toEqual([free.statusCode, free.json()]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const mails = readdirSync(outbox).map((file) => (JSON.parse(readFileSync(join(outbox, file), 'utf8')) as Mail).to);
    expect(mails).not.toContain(taken.email.toLowerCase());
    expect((await post(app, '/email', { email: taken.email, code: '123456' }, cookie)).statusCode).toBe(400);
    expect((await stored(user.id)).email).toBe(email.toLowerCase());
    expect((await stored(taken.user.id)).email).toBe(taken.email.toLowerCase());
  });

  it('refuses a code asked for by someone else, and an address taken since the code was sent', async () => {
    const app = await newApp();
    const ada = await signUp(app);
    const ben = await signUp(app);
    const next = newEmail();
    await post(app, '/email/code', { email: next }, ada.cookie);
    const code = codeOf(await nextMail(next.toLowerCase()));
    expect((await post(app, '/email', { email: next, code }, ben.cookie)).statusCode).toBe(400);
    await signUp(app, { email: next });
    expect((await post(app, '/email', { email: next, code }, ada.cookie)).statusCode).toBe(400);
    expect((await stored(ada.user.id)).email).toBe(ada.email.toLowerCase());
  });

  it('allows three tries per code, and waits before the next one (NFR-SEC-007)', async () => {
    const app = await newApp();
    const { cookie } = await signUp(app);
    const next = newEmail();
    await post(app, '/email/code', { email: next }, cookie);
    const code = codeOf(await nextMail(next.toLowerCase()));
    const again = await post(app, '/email/code', { email: next }, cookie);
    expect([again.statusCode, again.json<{ error: string }>().error]).toEqual([429, 'wait']);
    for (let i = 0; i < 3; i++) await post(app, '/email', { email: next, code: wrongFor(code) }, cookie);
    expect((await post(app, '/email', { email: next, code }, cookie)).statusCode).toBe(400);
  });

  it('needs a sign-in within the last 15 minutes, a session, and another address than now', async () => {
    const app = await newApp();
    const { email, cookie, user } = await signUp(app);
    expect((await post(app, '/email/code', { email: newEmail() })).statusCode).toBe(401);
    expect((await post(app, '/email', { email: newEmail(), code: '123456' })).statusCode).toBe(401);
    expect((await post(app, '/email/code', { email }, cookie)).json()).toEqual({ error: 'same_email' });
    expect((await post(app, '/email/code', { email: 'not an address' }, cookie)).statusCode).toBe(400);
    await database.pool.query(`UPDATE sessions SET created_at = now() - interval '16 minutes' WHERE user_id = $1`, [user.id]);
    const old = await post(app, '/email/code', { email: newEmail() }, cookie);
    expect([old.statusCode, old.json()]).toEqual([403, { error: 'sign_in_again' }]);
  });
});

describe('FR-ACC-001: deleting one\'s account', () => {
  const remove = (app: FastifyInstance, cookie: string) => post(app, '/delete-account', {}, cookie);
  const count = async (sql: string, values: unknown[]) => (await database.pool.query(sql, values)).rowCount;

  it('removes the account and its books, reactions, photo, devices, sign-in data and lone groups; audit keeps only the ID', async () => {
    const app = await newApp();
    const { cookie, email, user } = await signUp(app, { name: 'Ida' });
    const other = await createUser(database.pool, { displayName: 'Ole' });
    const { rows } = await database.pool.query<{ id: string }>(`INSERT INTO books (user_id, title, ring) VALUES ($1, 'Faust', 'europe') RETURNING id`, [user.id]);
    const othersBook = (await database.pool.query<{ id: string }>(`INSERT INTO books (user_id, title, ring) VALUES ($1, 'Emma', 'europe') RETURNING id`, [other.id])).rows[0]?.id;
    await database.pool.query(`INSERT INTO reactions (book_id, kind, user_id, emoji) VALUES ($1, 'started', $2, '🔥')`, [othersBook, user.id]);
    await database.pool.query(`INSERT INTO photos (user_id, image, version) VALUES ($1, '\\x00', 'v1')`, [user.id]);
    await database.pool.query(`INSERT INTO notification_settings (user_id) VALUES ($1)`, [user.id]);
    const alone = (await createGroup(database.pool, { name: 'Just me', creatorId: user.id })).group.id;
    // A group with another admin stays, without them.
    const shared = (await createGroup(database.pool, { name: 'Club', creatorId: other.id })).group.id;
    await addMembership(database.pool, { groupId: shared, userId: user.id, joinedVia: 'link', role: 'admin' });

    const response = await remove(app, cookie);
    expect([response.statusCode, response.json()]).toEqual([200, { status: 'deleted' }]);
    // The cookie is cleared and the session is gone.
    expect(String(response.headers['set-cookie'])).toMatch(/or\.session_token=;/);
    expect((await session(app, cookie)).user).toBeNull();

    expect(await count('SELECT 1 FROM users WHERE id = $1', [user.id])).toBe(0);
    for (const table of ['books', 'reactions', 'photos', 'cover_photos', 'notification_settings', 'sessions', 'auth_accounts', 'memberships']) {
      expect(await count(`SELECT 1 FROM ${table} WHERE user_id = $1`, [user.id]), table).toBe(0);
    }
    expect(await count('SELECT 1 FROM books WHERE id = $1', [rows[0]?.id])).toBe(0);
    expect(await count('SELECT 1 FROM groups WHERE id = $1', [alone])).toBe(0);
    expect(await count('SELECT 1 FROM groups WHERE id = $1', [shared])).toBe(1);
    // The address can no longer sign in.
    expect((await post(app, '/sign-in', { email, password: PASSWORD })).statusCode).toBe(401);
    await vi.waitFor(() => expect(events.find((e) => e.action === 'auth.account_deleted')).toMatchObject({ actorId: user.id }));
    expect(JSON.stringify(events)).not.toContain(email.toLowerCase());
  });

  it('asks to sign in again when the session is older than 15 minutes', async () => {
    const app = await newApp();
    const { cookie, email, user } = await signUp(app);
    await database.pool.query(`UPDATE sessions SET created_at = now() - interval '16 minutes' WHERE user_id = $1`, [user.id]);
    const refused = await remove(app, cookie);
    expect([refused.statusCode, refused.json()]).toEqual([403, { error: 'sign_in_again' }]);
    expect(await count('SELECT 1 FROM users WHERE id = $1', [user.id])).toBe(1);
    const fresh = cookieOf(await post(app, '/sign-in', { email, password: PASSWORD }));
    expect((await remove(app, fresh)).statusCode).toBe(200);
  });

  it('is refused while it would leave a group with members but without an admin, naming the groups', async () => {
    const app = await newApp();
    const { cookie, user } = await signUp(app);
    const other = await createUser(database.pool, { displayName: 'Ole' });
    const group = (await createGroup(database.pool, { name: 'Book club', creatorId: user.id })).group.id;
    await addMembership(database.pool, { groupId: group, userId: other.id, joinedVia: 'link' });
    const refused = await remove(app, cookie);
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'last_group_admin', names: ['Book club'] }]);
    expect(await count('SELECT 1 FROM users WHERE id = $1', [user.id])).toBe(1);
    // Once someone else is admin there, it works and the group stays.
    await setMemberRole(database.pool, group, other.id, 'admin');
    expect((await remove(app, cookie)).statusCode).toBe(200);
    expect(await count('SELECT 1 FROM groups WHERE id = $1', [group])).toBe(1);
  });

  it('is refused to the only app admin', async () => {
    const app = await newApp();
    const { cookie, user } = await signUp(app);
    for (const id of (await database.pool.query<{ user_id: string }>(`SELECT user_id FROM user_app_roles WHERE role = $1`, [APP_ADMIN])).rows.map((r) => r.user_id)) {
      await database.pool.query('DELETE FROM user_app_roles WHERE user_id = $1 AND role = $2', [id, APP_ADMIN]);
    }
    await grantAppRole(database.pool, user.id, APP_ADMIN);
    const refused = await remove(app, cookie);
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'last_app_admin' }]);
    // With a second app admin it works.
    await grantAppRole(database.pool, (await createUser(database.pool, { displayName: 'Ada' })).id, APP_ADMIN);
    expect((await remove(app, cookie)).statusCode).toBe(200);
  });

  it('needs a signed-in session', async () => {
    const app = await newApp();
    expect((await post(app, '/delete-account', {})).statusCode).toBe(401);
  });
});
