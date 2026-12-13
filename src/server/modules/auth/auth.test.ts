import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sameOrigin, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { DEV_SECRETS } from '../../../../scripts/dev-secrets.ts';
import { buildApp } from '../../core/app.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createGroup, createInvitation } from '../groups/index.ts';
import { appRolesOf, createUser } from './index.ts';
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

async function newApp(cooldownSeconds = 120) {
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

  it('ends the session on sign-out', async () => {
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
