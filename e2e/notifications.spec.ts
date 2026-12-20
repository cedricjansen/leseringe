import { expect, test } from '@playwright/test';
import { openSettings, signUp } from './helpers.ts';

/**
 * The push service is stood in for: a real subscription would need Google's servers. The page
 * gets a subscription as Chrome would make it, with keys of the right form.
 */
test.beforeEach(async ({ context }) => {
  await context.grantPermissions(['notifications']);
  await context.addInitScript(() => {
    // Headless Chromium reports "denied" even when granted.
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
    const point = new Uint8Array(65);
    point[0] = 4;
    for (let i = 1; i < 65; i++) point[i] = i;
    const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    let current: object | null = null;
    // Each test its own device: a device someone else turns on becomes theirs.
    const endpoint = localStorage.getItem('e2e-endpoint') ?? `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
    localStorage.setItem('e2e-endpoint', endpoint);
    const make = (key: ArrayBuffer) => ({
      endpoint,
      options: { applicationServerKey: key },
      toJSON: () => ({ endpoint, keys: { p256dh: b64(point), auth: b64(new Uint8Array(16).fill(7)) } }),
      unsubscribe: async () => {
        current = null;
        localStorage.removeItem('e2e-push');
        return true;
      },
    });
    PushManager.prototype.subscribe = async function (options?: PushSubscriptionOptionsInit) {
      const key = options?.applicationServerKey as Uint8Array;
      current = make(key.buffer as ArrayBuffer);
      localStorage.setItem('e2e-push', b64(key));
      return current as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      const saved = localStorage.getItem('e2e-push');
      if (!current && saved) {
        const raw = atob(saved.replace(/-/g, '+').replace(/_/g, '/'));
        current = make(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
      }
      return current as PushSubscription | null;
    };
  });
});

test('FR-NOTIF-001: notifications are switched on per device, and each kind can be turned off', async ({ page }) => {
  await signUp(page, 'Ada');
  await openSettings(page);
  const device = page.getByRole('switch', { name: 'Notifications on this device' });
  await expect(device).not.toBeChecked();
  // The choices show once the device is on; all of them are on at first.
  await expect(page.getByRole('switch', { name: 'Reactions to my posts' })).toHaveCount(0);
  await device.click();
  await expect(device).toBeChecked();
  // FR-COMMENT-005, FR-COMMENT-008: comments and mentions are switchable too.
  for (const name of ['Reactions to my posts', 'Comments and replies to me', 'Mentions of me', 'Someone finished a book', 'Someone started a book']) {
    await expect(page.getByRole('switch', { name })).toBeChecked();
  }
  await page.getByRole('switch', { name: 'Someone started a book' }).click();
  await expect(page.getByRole('switch', { name: 'Someone started a book' })).not.toBeChecked();
  await page.waitForResponse((r) => r.url().endsWith('/api/notifications/settings'));
  await page.getByRole('switch', { name: 'Mentions of me' }).click();
  await page.waitForResponse((r) => r.url().endsWith('/api/notifications/settings'));

  // Both are kept: the device is still on after a reload, and the choice too.
  await openSettings(page);
  await expect(device).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Someone started a book' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Someone finished a book' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Mentions of me' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Comments and replies to me' })).toBeChecked();

  await device.click();
  await expect(device).not.toBeChecked();
  await openSettings(page);
  await expect(device).not.toBeChecked();
});

test('FR-NOTIF-001: the service worker is served from the app itself', async ({ page }) => {
  const response = await page.request.get('/sw.js');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/javascript/);
  expect(await response.text()).toContain("addEventListener('push'");
});
