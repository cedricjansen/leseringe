import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, confirmSheet, groupLink, signUp, startBook } from './helpers.ts';

async function openMe(page: Page) {
  await page.goto('/me');
  await expect(page.getByText('Account', { exact: true })).toBeVisible();
}

test('FR-ACC-002: signing out ends the session and shows the sign-in screen', async ({ page }) => {
  await signUp(page);
  await openMe(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(((await (await page.request.get('/api/auth/session')).json()) as { user: unknown }).user).toBeNull();
});

test('FR-ACC-003: the display name changes everywhere at once', async ({ page }) => {
  await signUp(page, 'Ida');
  await openMe(page);
  const name = page.getByLabel('Display name');
  await expect(name).toHaveValue('Ida');
  await name.fill('Ida Maria');
  await name.press('Enter');
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Family');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Ida Maria (you)')).toBeVisible();
});

test('FR-ACC-004: changing the password needs the current one', async ({ page, browser }) => {
  const email = await signUp(page);
  await openMe(page);
  await page.getByRole('button', { name: 'Password' }).click();
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await page.getByLabel('Current password').fill('not my password');
  await page.getByLabel('New password', { exact: true }).fill('a brand new passphrase');
  await page.getByLabel('Repeat new password').fill('a brand new passphrase');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('The current password is not right.')).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password changed. Other devices are signed out.')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  const origin = new URL(page.url()).origin;
  const headers = { origin };
  expect((await other.request.post(`${origin}/api/auth/sign-in`, { headers, data: { email, password: PASSWORD } })).status()).toBe(401);
  expect((await other.request.post(`${origin}/api/auth/sign-in`, { headers, data: { email, password: 'a brand new passphrase' } })).status()).toBe(200);
  await other.context().close();
  // This device stays signed in.
  await page.getByRole('button', { name: 'Back to Me' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('FR-ACC-005: add a passkey, see it, and remove it', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await signUp(page);
  await openMe(page);
  await page.getByRole('button', { name: /^Passkeys/ }).click();
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(page.getByText('Passkey added. You can now sign in with Face ID.')).toBeVisible();
  await expect(page.getByText(/^Added /)).toHaveCount(1);

  await page.getByRole('button', { name: 'Remove' }).click();
  await confirmSheet(page, 'Remove');
  await expect(page.getByText(/^Added /)).toHaveCount(0);
  // A removed passkey no longer works.
  await page.getByRole('button', { name: 'Back to Me' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Use Face ID (passkey)' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
});

test('FR-ACC-001: deleting one\'s account, after asking, signs out for good', async ({ page }) => {
  const email = await signUp(page, 'Ida');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe' });
  await openMe(page);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('This cannot be undone.');
  await confirmSheet(page, 'Delete account');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const signIn = await page.request.post('/api/auth/sign-in', { headers: { origin: 'http://localhost:4317' }, data: { email, password: PASSWORD } });
  expect(signIn.status()).toBe(401);
});

test('FR-ACC-001: not while one is the only admin of a group with members', async ({ page, browser }) => {
  await signUp(page, 'Ida');
  const link = await groupLink(page, 'Family');
  const ben = await browser.newPage();
  await signUp(ben, 'Ben', link);
  await openMe(page);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await confirmSheet(page, 'Delete account');
  await expect(page.getByRole('alert')).toContainText('First make someone else admin of: Family.');
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible();
  await ben.close();
});
