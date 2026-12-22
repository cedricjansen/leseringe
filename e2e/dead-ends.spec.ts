import { expect, test } from '@playwright/test';
import { groupLink, signUp } from './helpers.ts';

test('NFR-UX-004: a map that cannot be loaded says so; the other tabs go on, and "Try again" brings it back', async ({ page, context }) => {
  await signUp(page, 'Ada');
  await page.goto('/activity');
  await expect(page.locator('.tabbar')).toBeVisible();
  await context.setOffline(true);
  const tab = (name: string) => page.locator('.tabbar').getByRole('button', { name, exact: true });
  await tab('Map').click();
  await expect(page.getByRole('alert')).toContainText('This screen couldn’t be loaded.');
  // Still offline: nothing is lost by trying.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await tab('Me').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Me' })).toBeVisible();
  await tab('Map').click();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.map-screen')).toBeVisible();
  await expect(page.getByText('This screen couldn’t be loaded.', { exact: false })).toHaveCount(0);
});

test('FR-ACC-002: a session that ended elsewhere leads to the sign-in screen, not to errors', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  await page.goto('/activity');
  await expect(page.locator('.tabbar')).toBeVisible();
  await page.context().clearCookies();
  await page.locator('.tabbar').getByRole('button', { name: 'Group', exact: true }).click();
  await expect(page.locator('.tabbar')).toHaveCount(0);
  await expect(page.getByLabel('Email')).toBeVisible();
});
