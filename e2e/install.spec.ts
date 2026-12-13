import { expect, test } from '@playwright/test';
import { signUp } from './helpers.ts';

test('NFR-UX-002: the sign-in page shows how to add the app to the home screen', async ({ page }) => {
  await page.goto('/');
  const banner = page.getByRole('region', { name: 'Add to home screen' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Add to your home screen');
  await expect(banner).toContainText('“Add to Home Screen”');
  expect((await banner.boundingBox())?.height).toBeLessThan(120);
  // It comes first on the page, before the sign-in.
  const bannerTop = (await banner.boundingBox())?.y ?? 0;
  expect(bannerTop).toBeLessThan((await page.getByRole('textbox').first().boundingBox())?.y ?? 0);
  await banner.getByRole('button', { name: 'Not now' }).tap();
  await expect(banner).toHaveCount(0);
});

test('NFR-UX-002: inside the app a slim banner, held back two weeks after "Not now"', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/activity');
  const banner = page.getByRole('region', { name: 'Add to home screen' });
  await expect(banner).toContainText('Share (or “⋯”), then “Add to Home Screen”.');
  expect((await banner.boundingBox())?.height).toBeLessThan(110);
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
