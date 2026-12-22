import { createECDH, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_SECRETS } from '../../../../scripts/dev-secrets.ts';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { buildApp } from '../../core/app.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import type { Registry } from '../../core/module.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership, createGroup } from '../groups/index.ts';
import type { Subscription } from './db/notifications.ts';
import { notificationsModule } from './index.ts';
import { pushKeys } from './keys.ts';
import type { createNotifier } from './notifier.ts';
import { isPushEndpoint, type SendResult } from './push.ts';
import type { Message } from './texts.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;
let events: AuditEvent[] = [];
let sent: { device: Subscription; message: Message }[] = [];
let notifier: ReturnType<typeof createNotifier> | undefined;
/** What the push service answers, by endpoint; "sent" otherwise. */
const answers = new Map<string, SendResult>();

const withModule = (module: ReturnType<typeof notificationsModule>): Registry => registry.map((m) => (m.name === 'notifications' ? module : m));
const build = (modules: Registry) =>
  buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules:\n  books: { enabled: true, search: false }\n  notifications: { enabled: true, testsPerHour: 3 }', modules),
    registry: modules,
    version: '1.0.0-abcdef0',
    audit: { record: async (event) => void events.push(event) },
    logger: createLogger(() => undefined),
  });

beforeAll(async () => {
  database = await testDatabase();
  app = await build(
    withModule(
      notificationsModule({
        send: () => async (device, message) => {
          sent.push({ device, message });
          return answers.get(device.endpoint) ?? 'sent';
        },
        made: (made) => (notifier = made),
      }),
    ),
  );
});
afterAll(async () => {
  await app.close();
  await database.drop();
});
beforeEach(() => {
  events = [];
  sent = [];
  answers.clear();
});

const person = async (name: string) => (await createUser(database.pool, { displayName: name })).id;
const call = (user: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, server = app) =>
  server.inject({ method, url: `/api${url}`, headers: { ...sameOrigin, 'x-test-user': user }, ...(payload ? { payload } : {}) });
/** A device as a browser describes it after subscribing. */
const device = (host = 'web.push.apple.com') => ({
  endpoint: `https://${host}/${randomBytes(12).toString('base64url')}`,
  keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
});
const turnOn = async (user: string, language: 'en' | 'de' | 'es' = 'en', host?: string) => {
  const d = device(host);
  expect((await call(user, 'POST', '/notifications/devices', { ...d, language })).statusCode).toBe(204);
  return d;
};
/** Two readers in a group, an outsider, each with a device. */
const readers = async () => {
  const [ada, ben, eve] = [await person('Ada'), await person('Ben'), await person('Eve')];
  const { group } = await createGroup(database.pool, { name: 'Readers', creatorId: ada });
  await addMembership(database.pool, { groupId: group.id, userId: ben, joinedVia: 'link' });
  const devices = { ada: await turnOn(ada, 'de'), ben: await turnOn(ben, 'en'), eve: await turnOn(eve) };
  return { ada, ben, eve, devices };
};
const settle = async () => notifier?.idle();
const startBook = async (user: string, title: string) =>
  ((await call(user, 'POST', '/books', { title, ring: 'europe', country: 'DE', pages: 300 })).json() as { book: { id: string } }).book.id;

describe('FR-NOTIF-001: the key a device subscribes with', () => {
  it('follows from the secret alone, and the secret must be a 32-byte key', () => {
    const keys = pushKeys(DEV_SECRETS.PUSH_KEY);
    expect(Buffer.from(keys.publicKey, 'base64url')).toHaveLength(65);
    expect(pushKeys(DEV_SECRETS.PUSH_KEY)).toEqual(keys);
    expect(() => pushKeys(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
  it('is given to signed-in people with their choices, all on at first', async () => {
    const ada = await person('Ada');
    const answer = (await call(ada, 'GET', '/notifications')).json() as { publicKey: string; settings: object };
    expect(answer.publicKey).toBe(pushKeys(DEV_SECRETS.PUSH_KEY).publicKey);
    expect(answer.settings).toEqual({ reactions: true, finished: true, started: true, comments: true, mentions: true });
    expect((await app.inject({ method: 'GET', url: '/api/notifications', headers: sameOrigin })).statusCode).toBe(401);
  });
  it('is not offered without the secret: there is nothing to turn on', async () => {
    const off = await build(withModule(notificationsModule({ keys: null })));
    const ada = await person('Ada');
    expect(((await call(ada, 'GET', '/notifications', undefined, off)).json() as { publicKey: null }).publicKey).toBeNull();
    expect((await call(ada, 'POST', '/notifications/devices', { ...device(), language: 'en' }, off)).statusCode).toBe(409);
    await off.close();
  });
});

describe('NFR-SEC-019: devices may only name a browser push service', () => {
  it('accepts the push services of Apple, Google, Mozilla and Microsoft only', () => {
    for (const host of ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com', 'wns2-am3p.notify.windows.com']) {
      expect(isPushEndpoint(`https://${host}/abc`)).toBe(true);
    }
    for (const url of ['http://web.push.apple.com/abc', 'https://127.0.0.1/abc', 'https://evil.example/abc', 'https://web.push.apple.com.evil.example/x', 'not a url']) {
      expect(isPushEndpoint(url)).toBe(false);
    }
  });
  it('refuses other addresses and malformed keys', async () => {
    const ada = await person('Ada');
    const good = device();
    // A key starts with the byte 4: one that is random throughout would be right once in 256 runs.
    for (const body of [
      { ...good, endpoint: 'https://169.254.169.254/latest', language: 'en' },
      { ...good, keys: { ...good.keys, p256dh: Buffer.concat([Buffer.from([5]), randomBytes(64)]).toString('base64url') }, language: 'en' },
      { ...good, keys: { ...good.keys, auth: 'short' }, language: 'en' },
      { ...good, language: 'fr' },
      { ...good, language: 'en', extra: 1 },
    ]) {
      expect((await call(ada, 'POST', '/notifications/devices', body)).statusCode).toBe(400);
    }
  });
});

describe('FR-NOTIF-001: who hears what', () => {
  it('tells the reader\'s groups of a started and a finished book, each in their language, never outsiders', async () => {
    const { ada, ben, devices } = await readers();
    const bookId = await startBook(ben, 'Der Schwarm');
    await settle();
    expect(sent.map((s) => s.device.endpoint)).toEqual([devices.ada.endpoint]);
    expect(sent[0]?.message).toEqual({ title: 'Ben liest ein neues Buch', body: 'Der Schwarm', tag: `started-${bookId}`, url: '/activity' });
    await vi.waitFor(() => expect(events.at(-1)?.action).toBe('books.start'));

    sent = [];
    await call(ada, 'POST', '/books', { title: 'Faust', ring: 'europe', country: 'DE', pages: 300 });
    await settle();
    expect(sent.map((s) => s.message.title)).toEqual(['Ada started reading']);

    sent = [];
    await call(ben, 'POST', `/books/${bookId}/finish`, { rating: 5 });
    await settle();
    expect(sent.map((s) => [s.device.endpoint, s.message.title])).toEqual([[devices.ada.endpoint, 'Ben hat ein Buch gelesen']]);
  });

  it('tells an entry\'s owner of a reaction, but not of their own, and the same news only once an hour', async () => {
    const { ada, ben, devices } = await readers();
    const bookId = await startBook(ben, 'Der Schwarm');
    await settle();
    sent = [];
    await call(ada, 'PUT', `/books/${bookId}/reactions/started`, { emoji: '🔥' });
    await settle();
    expect(sent.map((s) => [s.device.endpoint, s.message.title, s.message.body])).toEqual([[devices.ben.endpoint, 'Ada reacted 🔥', 'to “Der Schwarm”']]);
    sent = [];
    await call(ada, 'PUT', `/books/${bookId}/reactions/started`, { emoji: '❤️' });
    await call(ben, 'PUT', `/books/${bookId}/reactions/started`, { emoji: '👍' });
    await call(ben, 'POST', `/books/${bookId}/finish`, {});
    await call(ben, 'POST', `/books/${bookId}/unfinish`, {});
    await call(ben, 'POST', `/books/${bookId}/finish`, {});
    await settle();
    expect(sent.map((s) => s.message.tag)).toEqual([`finished-${bookId}`]);
  });

  it('leaves out what a person turned off', async () => {
    const { ada, ben } = await readers();
    expect((await call(ada, 'PUT', '/notifications/settings', { reactions: true, finished: true, started: false })).statusCode).toBe(200);
    await vi.waitFor(() => expect(events.at(-1)?.action).toBe('notifications.settings'));
    expect(((await call(ada, 'GET', '/notifications')).json() as { settings: object }).settings).toEqual({ reactions: true, finished: true, started: false, comments: true, mentions: true });
    const bookId = await startBook(ben, 'Der Schwarm');
    await settle();
    expect(sent).toEqual([]);
    await call(ben, 'POST', `/books/${bookId}/finish`, {});
    await settle();
    expect(sent).toHaveLength(1);
  });

  it('forgets a device the push service no longer knows', async () => {
    const { ada, ben, devices } = await readers();
    answers.set(devices.ada.endpoint, 'gone');
    await startBook(ben, 'Der Schwarm');
    await settle();
    expect(sent).toHaveLength(1);
    expect(((await call(ada, 'POST', '/notifications/devices/check', { endpoint: devices.ada.endpoint })).json() as { on: boolean }).on).toBe(false);
  });
});

describe('FR-NOTIF-001: each device turns them on and off for itself', () => {
  it('turns off one device; a device someone else signs in on is theirs from then on', async () => {
    const { ada, ben, devices } = await readers();
    const check = async (user: string, endpoint: string) => ((await call(user, 'POST', '/notifications/devices/check', { endpoint })).json() as { on: boolean }).on;
    expect(await check(ada, devices.ada.endpoint)).toBe(true);
    // Ben signs in on Ada's phone and turns notifications on there.
    expect((await call(ben, 'POST', '/notifications/devices', { ...devices.ada, language: 'en' })).statusCode).toBe(204);
    expect(await check(ada, devices.ada.endpoint)).toBe(false);
    expect(await check(ben, devices.ada.endpoint)).toBe(true);
    // Only one's own device can be turned off.
    await call(ada, 'POST', '/notifications/devices/remove', { endpoint: devices.ben.endpoint });
    expect(await check(ben, devices.ben.endpoint)).toBe(true);
    await call(ben, 'POST', '/notifications/devices/remove', { endpoint: devices.ben.endpoint });
    await vi.waitFor(() => expect(events.at(-1)?.action).toBe('notifications.off'));
    expect(await check(ben, devices.ben.endpoint)).toBe(false);
  });

  it('sends a test to one\'s own devices, a few times an hour', async () => {
    const ada = await person('Ada');
    await turnOn(ada, 'de');
    const answer = await call(ada, 'POST', '/notifications/test', {});
    expect(answer.json()).toEqual({ sent: 1 });
    expect(sent[0]?.message.title).toBe('Benachrichtigungen sind an');
    await call(ada, 'POST', '/notifications/test', {});
    await call(ada, 'POST', '/notifications/test', {});
    expect((await call(ada, 'POST', '/notifications/test', {})).statusCode).toBe(429);
  });
});

describe('FR-COMMENT-005, FR-COMMENT-008: comments, replies and mentions', () => {
  /** Ada, Ben, Cleo in a group, each with a device in English; Ben owns the entry. */
  const three = async () => {
    const [ada, ben, cleo] = [await person('Ada'), await person('Ben'), await person('Cleo')];
    const { group } = await createGroup(database.pool, { name: 'Readers', creatorId: ada });
    for (const member of [ben, cleo]) await addMembership(database.pool, { groupId: group.id, userId: member, joinedVia: 'link' });
    const devices = { ada: await turnOn(ada), ben: await turnOn(ben), cleo: await turnOn(cleo) };
    const bookId = await startBook(ben, 'Pachinko');
    await settle();
    sent = [];
    return { ada, ben, cleo, devices, bookId };
  };
  const comment = async (user: string, bookId: string, body: string, answers?: string) =>
    ((await call(user, 'POST', `/books/${bookId}/comments/started`, { body, ...(answers ? { answers } : {}) })).json() as { id: string }).id;
  const told = () => sent.map((s) => [s.device.endpoint, s.message.title, s.message.body]);

  it('the owner hears of a comment, the answered of a reply, the mentioned of a mention; each once, never of their own', async () => {
    const { ada, ben, cleo, devices, bookId } = await three();
    const first = await comment(ada, bookId, 'Is it good?');
    await settle();
    expect(told()).toEqual([[devices.ben.endpoint, 'Ada commented on “Pachinko”', 'Is it good?']]);
    expect(sent[0]?.message.url).toBe(`/activity/book/${bookId}`);
    sent = [];
    // Ben answers Ada on his own entry: Ada hears "replied"; Ben is not told of his own.
    await comment(ben, bookId, 'Very!', first);
    await settle();
    expect(told()).toEqual([[devices.ada.endpoint, 'Ben replied to you on “Pachinko”', 'Very!']]);
    sent = [];
    // Cleo answers Ada and mentions Ben: Ben hears "mentioned" only (not also "commented").
    await comment(cleo, bookId, `Agree with <@${ben}>`, first);
    await settle();
    expect(told()).toEqual([
      [devices.ben.endpoint, 'Cleo mentioned you on “Pachinko”', 'Agree with @Ben'],
      [devices.ada.endpoint, 'Cleo replied to you on “Pachinko”', 'Agree with @Ben'],
    ]);
  });

  it('an edit tells only those it newly mentions', async () => {
    const { ada, ben, cleo, devices, bookId } = await three();
    const id = await comment(ada, bookId, 'Hm');
    await settle();
    sent = [];
    await call(ada, 'PUT', `/books/comments/${id}`, { body: `Hm <@${cleo}>` });
    await settle();
    expect(told()).toEqual([[devices.cleo.endpoint, 'Ada mentioned you on “Pachinko”', 'Hm @Cleo']]);
    sent = [];
    await call(ada, 'PUT', `/books/comments/${id}`, { body: `Hm <@${cleo}>!` });
    await settle();
    expect(sent).toEqual([]);
    expect(ben).toBeTruthy();
  });

  it('switched off, comments and mentions are not sent; an app without the new switches keeps them', async () => {
    const { ada, ben, cleo, bookId } = await three();
    expect((await call(ben, 'PUT', '/notifications/settings', { reactions: true, finished: true, started: true, comments: false, mentions: true })).statusCode).toBe(200);
    expect((await call(cleo, 'PUT', '/notifications/settings', { reactions: true, finished: true, started: true, comments: true, mentions: false })).statusCode).toBe(200);
    await comment(ada, bookId, `Hi <@${cleo}>`);
    await settle();
    expect(sent).toEqual([]);
    // An older app sends only the first three: Ben's choice for comments stays off.
    await call(ben, 'PUT', '/notifications/settings', { reactions: false, finished: true, started: true });
    expect(((await call(ben, 'GET', '/notifications')).json() as { settings: object }).settings).toEqual({ reactions: false, finished: true, started: true, comments: false, mentions: true });
  });
});

describe('NFR-I18N-003: notifications in Spanish (Mexico)', () => {
  it('a device set to Spanish is told in Spanish', async () => {
    const [ada, ben] = [await person('Ada'), await person('Ben')];
    const { group } = await createGroup(database.pool, { name: 'Lectores', creatorId: ada });
    await addMembership(database.pool, { groupId: group.id, userId: ben, joinedVia: 'link' });
    await turnOn(ada, 'es');
    await startBook(ben, 'Pedro Páramo');
    await settle();
    expect(sent.map((s) => [s.message.title, s.message.body])).toEqual([['Ben empezó a leer', 'Pedro Páramo']]);
  });
});
