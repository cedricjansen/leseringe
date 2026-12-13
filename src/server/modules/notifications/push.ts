import { Agent } from 'node:https';
import { sendNotification } from 'web-push';
import { isAllowedUrl, publicOnlyLookup } from '../../core/net/outbound.ts';
import type { Subscription } from './db/notifications.ts';
import type { PushKeys } from './keys.ts';
import type { Message } from './texts.ts';

/**
 * NFR-SEC-019: the push services of the browsers; a device's address must point to one of them,
 * so the server never sends anything elsewhere.
 */
export const PUSH_HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/, // Chrome, Android
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^web\.push\.apple\.com$/, // Safari, iPhone and iPad
  /^[a-z0-9-]{1,63}\.notify\.windows\.com$/, // Edge
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    return isAllowedUrl(new URL(endpoint), PUSH_HOSTS);
  } catch {
    return false;
  }
}

/** "gone": the device no longer takes messages, so it is forgotten. */
export type SendResult = 'sent' | 'gone' | 'failed';
export type Sender = (subscription: Subscription, message: Message) => Promise<SendResult>;

/** How long a push service keeps a message for a device that is off: a day, then it is old news. */
const KEEP_SECONDS = 86_400;

/** Sends with web-push, only to push services, never to private addresses, with a time limit. */
export function webPushSender(keys: PushKeys, subject: string): Sender {
  const agent = new Agent({ lookup: publicOnlyLookup() as never, keepAlive: true });
  return async (subscription, message) => {
    if (!isPushEndpoint(subscription.endpoint)) return 'gone';
    try {
      await sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify(message),
        { vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: KEEP_SECONDS, agent, timeout: 10_000 },
      );
      return 'sent';
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      return status === 404 || status === 410 ? 'gone' : 'failed';
    }
  };
}
