import { expect, test } from '@playwright/test';

test('NFR-ARCH-001: the server serves the app and the API from one origin', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Olympic Reading' })).toBeVisible();
  const health = await page.request.get('/api/system/health');
  expect(await health.json()).toEqual({ status: 'ok' });
});

test('NFR-REL-001: frontend and backend have the same x.y.z-hash version', async ({ page }) => {
  await page.goto('/');
  const frontend = await page.locator('html').getAttribute('data-app-version');
  const backend = ((await (await page.request.get('/api/system/info')).json()) as { version: string }).version;
  expect(frontend).toMatch(/^\d+\.\d+\.\d+-[0-9a-f]{7}$/);
  expect(frontend).toBe(backend);
});

test('NFR-PLAT-002: the page fits 375 px without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('NFR-SEC-009: the app runs under its content security policy without violations', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const response = await page.goto('/');
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page.getByRole('heading', { name: 'Olympic Reading' })).toBeVisible();
  expect(violations).toEqual([]);
});
