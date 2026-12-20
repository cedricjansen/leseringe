import { api } from '../../core/api.ts';
import { currentDevice, isApple } from '../../core/install.ts';

/**
 * FR-NOTIF-001: whether this device can show notifications. On iPhone and iPad only once the
 * app runs from the home screen.
 */
export type Support = 'yes' | 'homeScreenFirst' | 'no';

export interface Capabilities {
  readonly serviceWorker: boolean;
  readonly pushManager: boolean;
  readonly notification: boolean;
  readonly apple: boolean;
  readonly standalone: boolean;
}

export function supportOf(c: Capabilities): Support {
  if (c.serviceWorker && c.pushManager && c.notification) return 'yes';
  return c.apple && !c.standalone ? 'homeScreenFirst' : 'no';
}

export function capabilities(): Capabilities {
  const device = currentDevice();
  return {
    serviceWorker: 'serviceWorker' in navigator,
    pushManager: 'PushManager' in window,
    notification: 'Notification' in window,
    apple: isApple(device),
    standalone: device.standalone,
  };
}

/** The key as the browser wants it. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const worker = () => navigator.serviceWorker.register('/sw.js', { scope: '/' });

/** This device's subscription, if it has one and the server still counts it as this person's. */
export async function deviceIsOn(): Promise<boolean> {
  if (Notification.permission !== 'granted') return false;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  const result = await api<{ on: boolean }>('POST', 'notifications/devices/check', { endpoint: subscription.endpoint });
  return result.ok && result.data.on;
}

export type TurnOnResult = 'on' | 'denied' | 'failed';

/** Asks for permission, subscribes this device and tells the server. */
export async function turnOn(publicKey: string, language: string): Promise<TurnOnResult> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  try {
    const registration = await worker();
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    // A subscription made with another key cannot be used; make a new one.
    const key = subscription?.options.applicationServerKey;
    if (subscription && key && btoa(String.fromCharCode(...new Uint8Array(key))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const json = subscription.toJSON();
    const result = await api('POST', 'notifications/devices', {
      endpoint: subscription.endpoint,
      keys: { p256dh: json.keys?.['p256dh'] ?? '', auth: json.keys?.['auth'] ?? '' },
      // NFR-I18N-003: the device's notifications in the app's language.
      language: language === 'de' || language === 'es' ? language : 'en',
    });
    return result.ok ? 'on' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Unsubscribes this device and tells the server. */
export async function turnOff(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await api('POST', 'notifications/devices/remove', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
