import { expect, test } from '@playwright/test';
import { signUp } from './helpers.ts';

test('NFR-UX-002, NFR-UX-005: the sign-in page shows the banner as a compact row below the form', async ({ page }) => {
  await page.goto('/');
  const banner = page.getByRole('region', { name: 'Add to home screen' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Add to your home screen');
  await expect(banner).toContainText('“Add to Home Screen”');
  expect((await banner.boundingBox())?.height).toBeLessThanOrEqual(64);
  // Signing in comes first; the banner follows the form.
  const bannerTop = (await banner.boundingBox())?.y ?? 0;
  expect(bannerTop).toBeGreaterThan((await page.getByRole('textbox').first().boundingBox())?.y ?? 0);
  await banner.getByRole('button', { name: 'Not now' }).tap();
  await expect(banner).toHaveCount(0);
});

test('NFR-UX-002, NFR-UX-005: inside the app only on Activity, compact, held back two weeks after "Not now"', async ({ page }) => {
  await signUp(page, 'Ada');
  const banner = page.getByRole('region', { name: 'Add to home screen' });
  for (const tab of ['add', 'group', 'map', 'me']) {
    await page.goto(`/${tab}`);
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
    await expect(banner, tab).toHaveCount(0);
  }
  await page.goto('/activity');
  await expect(banner).toContainText('Share (or “⋯”), then “Add to Home Screen”.');
  expect((await banner.boundingBox())?.height).toBeLessThanOrEqual(64);
  await banner.getByRole('button', { name: 'Not now' }).tap();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test('NFR-UX-002: no banner when the app runs from the home screen', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('/');
  await expect(page.getByRole('textbox').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Add to home screen' })).toHaveCount(0);
});
