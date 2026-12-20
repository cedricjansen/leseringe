import { expect, test } from '@playwright/test';
import { confirmSheet, signUp } from './helpers.ts';

test('FR-GROUP-005, FR-RBAC-003, FR-GROUP-002: create named groups and switch between them', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await expect(page.getByText('You are not in a group yet.')).toBeVisible();

  await page.getByLabel('Group name').fill('Sunday Readers');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();
  await expect(page.getByText('Ada (you)')).toBeVisible();
  await expect(page.getByText('Admin', { exact: true })).toBeVisible();

  // A second group, made with the + button beside the switcher; a long name is shortened, not wrapped.
  const long = 'Neighbourhood Book Club North Side East';
  await page.getByRole('button', { name: 'New group' }).click();
  const create = page.getByRole('dialog', { name: 'New group' });
  await expect(create.getByLabel('Group name')).toBeFocused();
  await create.getByLabel('Group name').fill(long);
  await create.getByLabel('Visibility').selectOption('public');
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: `Switch group, now ${long}` })).toBeVisible();

  // The switcher only switches.
  await page.getByRole('button', { name: /^Switch group/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Groups' });
  await expect(sheet.getByLabel('Group name')).toHaveCount(0);
  // The dimmed background covers the whole screen, tab bar included, and the sheet sits on top.
  const viewport = page.viewportSize();
  const scrim = await page.locator('.scrim').boundingBox();
  expect(scrim && [scrim.x, scrim.y, scrim.width, scrim.height]).toEqual([0, 0, viewport?.width, viewport?.height]);
  const tabbar = page.getByRole('navigation', { name: 'Screens' });
  const covered = await tabbar.evaluate((nav) => {
    const r = nav.getBoundingClientRect();
    return !nav.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  expect(covered).toBe(true);
  await sheet.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: /^Switch group/ }).click();
  await sheet.getByRole('button', { name: /Sunday Readers/ }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();

  // The choice is remembered.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();
});

test('FR-GROUP-013, FR-RBAC-002: settings save by themselves; the last admin cannot leave', async ({ page }) => {
  await signUp(page, 'Bea');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Old name');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Group settings' })).toBeVisible();

  // Renaming saves when leaving the field; visibility when chosen.
  const name = page.getByRole('textbox', { name: 'Group name' });
  await name.fill('New name');
  await name.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await page.getByLabel('Visibility').selectOption('public');
  await expect(page.locator('.row-value', { hasText: 'Public' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Bea is admin' })).toBeChecked();

  await page.getByRole('button', { name: 'Leave group' }).click();
  await confirmSheet(page, 'Leave group');
  await expect(page.getByRole('alert')).toContainText('only admin');

  await page.getByRole('button', { name: 'Back to Group' }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now New name' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delete group' }).click();
  await confirmSheet(page, 'Delete group');
  await expect(page.getByText('You are not in a group yet.')).toBeVisible();
});
