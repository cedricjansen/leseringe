import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { readSecret } from '../../core/secrets.ts';
import { DEFAULT_SETTINGS, hasSubscription, LANGUAGES, removeSubscription, saveSettings, saveSubscription, settingsOf, type Language } from './db/notifications.ts';
import { PUSH_SECRET, pushKeys, type PushKeys } from './keys.ts';
import { createNotifier, type Notifier } from './notifier.ts';
import { isPushEndpoint, webPushSender, type Sender } from './push.ts';

export type { Notifier } from './notifier.ts';

declare module '../../core/module.ts' {
  interface AppServices {
    /** FR-NOTIF-001: tells people what happens in their groups. Only when this module is on. */
    notifier: Notifier;
  }
}

/** A device's public key: an uncompressed P-256 point, 65 bytes. */
const p256dh = z
  .string()
  .regex(/^[A-Za-z0-9_-]{80,100}$/)
  .refine((value) => {
    const bytes = Buffer.from(value, 'base64url');
    return bytes.length === 65 && bytes[0] === 4;
  }, 'Not a device key.');
/** A device's shared secret: 16 bytes. */
const auth = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,40}$/)
  .refine((value) => Buffer.from(value, 'base64url').length === 16, 'Not a device secret.');
const endpoint = z.string().max(1000).refine(isPushEndpoint, 'Not a push service.');

export interface NotificationsOptions {
  /** Instead of web-push, e.g. in tests. */
  readonly send?: (keys: PushKeys, subject: string) => Sender;
  /** Instead of the secret PUSH_KEY. */
  readonly keys?: PushKeys | null;
  /** Receives the notifier once made, e.g. so a test can wait until everything is sent. */
  readonly made?: (notifier: ReturnType<typeof createNotifier>) => void;
}

/**
 * Push notifications (T19, FR-NOTIF-001), under /api/notifications. Each device turns them on
 * for itself; each person chooses what they hear about. Without the secret PUSH_KEY the module
 * offers nothing to turn on.
 */
export function notificationsModule(options: NotificationsOptions = {}) {
  return defineModule({
    name: 'notifications',
    dependsOn: ['auth', 'groups'],
    settings: z.strictObject({
      /** Who sends, as push services want to know (RFC 8292): the app's address or a mailto: address. */
      subject: z
        .string()
        .regex(/^(https:\/\/|mailto:)\S{3,200}$/)
        .default('https://leseringe.de'),
      /** Test messages per address and hour. */
      testsPerHour: z.number().int().min(1).max(100).default(5),
    }),
    services(ctx) {
      const keys = keysOf(options);
      if (!keys) {
        ctx.log.info({ event: 'push_info', errorCode: 'no_push_key' });
        return {};
      }
      const send = (options.send ?? webPushSender)(keys, ctx.settings.subject);
      const notifier = createNotifier({ db: ctx.db, log: ctx.log, send });
      options.made?.(notifier);
      return { notifier };
    },
    routes(scope, ctx) {
      const me = (request: { actorId?: string | null }) => request.actorId ?? '';
      const keys = keysOf(options);
      const notifier = ctx.services.notifier as ReturnType<typeof createNotifier> | undefined;

      // What the Me screen shows: the key a device subscribes with (none: nothing to turn on) and one's choices.
      scope.get('/', { config: { permission: 'signedIn', audit: false } }, async (request) => ({
        publicKey: keys && notifier ? keys.publicKey : null,
        settings: await settingsOf(ctx.db, me(request)),
      }));

      // FR-NOTIF-001: what one hears about.
      scope.put(
        '/settings',
        {
          config: { permission: 'signedIn', audit: { action: 'notifications.settings' } },
          // The comment kinds (T36) may be missing from an app opened before they existed: kept then.
          schema: {
            body: z.strictObject({ reactions: z.boolean(), finished: z.boolean(), started: z.boolean(), comments: z.boolean().optional(), mentions: z.boolean().optional() }),
          },
        },
        async (request) => {
          const chosen = request.body as Partial<typeof DEFAULT_SETTINGS>;
          const settings = { ...(await settingsOf(ctx.db, me(request))), ...chosen };
          await saveSettings(ctx.db, me(request), settings);
          return { settings };
        },
      );

      // This device turns notifications on.
      scope.post(
        '/devices',
        {
          config: { permission: 'signedIn', audit: { action: 'notifications.on' } },
          schema: {
            body: z.strictObject({
              endpoint,
              keys: z.strictObject({ p256dh, auth }),
              language: z.enum(LANGUAGES as [Language, ...Language[]]),
            }),
          },
        },
        async (request, reply) => {
          if (!notifier) return reply.code(409).send({ error: 'unavailable' });
          const body = request.body as { endpoint: string; keys: { p256dh: string; auth: string }; language: Language };
          await saveSubscription(ctx.db, { endpoint: body.endpoint, userId: me(request), p256dh: body.keys.p256dh, auth: body.keys.auth, language: body.language });
          return reply.code(204).send();
        },
      );

      // This device turns them off again.
      scope.post(
        '/devices/remove',
        { config: { permission: 'signedIn', audit: { action: 'notifications.off' } }, schema: { body: z.strictObject({ endpoint: z.string().max(1000) }) } },
        async (request, reply) => {
          await removeSubscription(ctx.db, me(request), (request.body as { endpoint: string }).endpoint);
          return reply.code(204).send();
        },
      );

      // Whether this device is still on for this person (after someone else used it, it is not).
      scope.post(
        '/devices/check',
        { config: { permission: 'signedIn', audit: false }, schema: { body: z.strictObject({ endpoint: z.string().max(1000) }) } },
        async (request) => ({ on: await hasSubscription(ctx.db, me(request), (request.body as { endpoint: string }).endpoint) }),
      );

      // A message to one's own devices, to see that it works.
      scope.post(
        '/test',
        {
          config: { permission: 'signedIn', audit: { action: 'notifications.test' }, rateLimit: { max: ctx.settings.testsPerHour, timeWindow: 3_600_000 } },
          schema: { body: z.strictObject({}) },
        },
        async (request, reply) => {
          if (!notifier) return reply.code(409).send({ error: 'unavailable' });
          return { sent: await notifier.test(me(request)) };
        },
      );
    },
  });
}

/** The key pair, if the secret is there. */
function keysOf(options: NotificationsOptions): PushKeys | null {
  if (options.keys !== undefined) return options.keys;
  const secret = readSecret(PUSH_SECRET);
  return secret ? pushKeys(secret) : null;
}
