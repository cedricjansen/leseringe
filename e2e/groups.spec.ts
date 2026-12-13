import { expect, test } from '@playwright/test';
import { signUp } from './helpers.ts';

test('FR-GROUP-005, FR-RBAC-003, FR-GROUP-002: create named groups and switch between them', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await expect(page.getByText('You are not in a group yet.')).toBeVisible();

  await page.getByLabel('Group name').fill('Sunday Readers');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();
  await expect(page.getByText('Ada (you)')).toBeVisible();
  await expect(page.getByText('Admin', { exact: true })).toBeVisible();

  // A second group, made from the switcher; a long name is shortened, not wrapped.
  const long = 'Neighbourhood Book Club North Side East';
  await page.getByRole('button', { name: /^Switch group/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Groups' });
  await sheet.getByLabel('Group name').fill(long);
  await sheet.getByLabel('Visibility').selectOption('public');
  await sheet.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: `Switch group, now ${long}` })).toBeVisible();

  await page.getByRole('button', { name: /^Switch group/ }).click();
  await sheet.getByRole('button', { name: /Sunday Readers/ }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();

  // The choice is remembered.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();
});

test('FR-GROUP-013: the admin renames and deletes; the last admin cannot leave', async ({ page }) => {
  await signUp(page, 'Bea');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Old name');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Group settings' })).toBeVisible();

  await page.getByLabel('Group name').fill('New name');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now New name' })).toBeVisible();

  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Leave group' }).click();
  await expect(page.getByRole('alert')).toContainText('only admin');

  await page.getByRole('button', { name: 'Delete group' }).click();
  await expect(page.getByText('You are not in a group yet.')).toBeVisible();
});
