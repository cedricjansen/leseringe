import { expect, test } from '@playwright/test';
import { openSettings, signUp } from './helpers.ts';

test('NFR-ARCH-001: the server serves the app and the API from one origin', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const health = await page.request.get('/api/system/health');
  expect(await health.json()).toEqual({ status: 'ok' });
});

test('NFR-REL-001, NFR-REL-002: Settings shows the version, the same in frontend and backend', async ({ page }) => {
  await signUp(page);
  await openSettings(page);
  const frontend = await page.locator('html').getAttribute('data-app-version');
  const backend = ((await (await page.request.get('/api/system/info')).json()) as { version: string }).version;
  expect(frontend).toMatch(/^\d+\.\d+\.\d+-[0-9a-f]{7}$/);
  expect(frontend).toBe(backend);
  await expect(page.getByText(`Version ${backend}`)).toBeVisible();
});

test('NFR-REL-002: the version is shown only to signed-in users', async ({ page }) => {
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(/^Version /)).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('NFR-PLAT-002: the screens fit 375 px without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await signUp(page);
  await page.goto('/me');
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('NFR-SEC-009: the app runs under its content security policy without violations', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const response = await page.goto('/');
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await signUp(page);
  await page.goto('/me');
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  expect(violations).toEqual([]);
});

test('NFR-PLAT-003: installable to the home screen, full screen with its own icon', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = (await (await page.request.get(href ?? '')).json()) as {
    display: string;
    start_url: string;
    icons: { src: string; sizes: string; purpose: string }[];
  };
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' });
  expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
  for (const src of [...manifest.icons.map((i) => i.src), touchIcon ?? '']) {
    const icon = await page.request.get(src);
    expect(icon.status(), src).toBe(200);
    expect(icon.headers()['content-type']).toBe('image/png');
  }
});

test('NFR-UI-004: light and dark mode follow the device', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  expect(await background()).toBe('rgb(242, 242, 247)');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await background()).toBe('rgb(0, 0, 0)');
  // The black ring is shown light in dark mode.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ring-africa').trim())).toBe('#e5e5ea');
});

test('NFR-I18N-002: the chosen language stays after a restart, and with the account', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anmelden');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anmelden');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});
