import { expect, test, type Page } from '@playwright/test';
import { signUp, startBook } from './helpers.ts';

/** Holds back the answers of `path` until `release` is called, so what shows meanwhile can be seen. */
async function holdBack(page: Page, path: RegExp) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(path, async (route) => {
    await gate;
    await route.continue();
  });
  return () => release();
}

const loading = (page: Page) => page.locator('.skeleton[aria-busy="true"]');

test('NFR-UX-003: the board shows entry shapes while it loads', async ({ page }) => {
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe' });
  const release = await holdBack(page, /\/api\/books\/board/);
  await page.goto('/activity');
  await expect(loading(page).first()).toBeVisible();
  await expect(loading(page).first()).toHaveAccessibleName('Loading…');
  await expect(loading(page).locator('.ev-card')).toHaveCount(3);
  release();
  await expect(page.locator('article b', { hasText: 'Der Schwarm' })).toBeVisible();
  await expect(loading(page)).toHaveCount(0);
});

test('NFR-UX-003: the profile and the account show their shapes while they load', async ({ page }) => {
  await signUp(page, 'Ada');
  const release = await holdBack(page, /\/api\/(books\/profile|auth\/account)/);
  await page.goto('/me');
  await expect(page.locator('.skeleton .profile-rings')).toBeVisible();
  await expect(page.locator('.skeleton .bone-cover-small').first()).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.skeleton .bone-short').first()).toBeVisible();
  release();
  await expect(page.getByRole('button', { name: /Passkeys/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Me' }).click();
  await expect(page.getByText(/rings filled/)).toBeVisible();
  await expect(page.locator('.skeleton')).toHaveCount(0);
});

test('NFR-UX-003: the group shows members\' shapes while it loads', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Family');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Ada (you)')).toBeVisible();
  const release = await holdBack(page, /\/api\/groups(\/|$|\?)/);
  await page.reload();
  await expect(loading(page).locator('.bone-avatar')).toHaveCount(3);
  release();
  await expect(page.getByText('Ada (you)')).toBeVisible();
  await expect(loading(page)).toHaveCount(0);
});

test('NFR-UX-003: the map shows sea and grey land until it has drawn itself', async ({ page }) => {
  await signUp(page, 'Ada');
  const release = await holdBack(page, /\/assets\/MapScreen-[^/]*\.js$/);
  await page.goto('/map');
  await expect(page.locator('.map-skeleton')).toBeVisible();
  release();
  await expect(page.locator('.map-skeleton')).toHaveCount(0);
});
