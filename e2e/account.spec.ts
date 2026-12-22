import { expect, test } from '@playwright/test';
import { PASSWORD, codeFor, confirmSheet, groupLink, newEmail, openSettings, signUp, startBook } from './helpers.ts';

test('FR-ACC-002, NFR-UI-014: signing out asks first, ends the session and shows the sign-in screen', async ({ page }) => {
  await signUp(page);
  await openSettings(page);
  // NFR-UI-014: red text without an icon, last in Settings.
  const signOut = page.getByRole('button', { name: 'Sign out' });
  await expect(signOut).toHaveCSS('color', 'rgb(255, 59, 48)');
  await expect(signOut.locator('.row-icon')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete account' }).locator('.row-icon')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Password/ }).locator('.row-icon')).toHaveCount(1);
  await signOut.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Account', { exact: true })).toBeVisible();
  await signOut.click();
  await confirmSheet(page, 'Sign out');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(((await (await page.request.get('/api/auth/session')).json()) as { user: unknown }).user).toBeNull();
});

test('FR-ACC-003, FR-ACC-006: the display name is changed in "Edit profile" and shows everywhere at once', async ({ page }) => {
  await signUp(page, 'Ida');
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Ida', exact: true })).toBeVisible();
  // Cancel leaves it unchanged.
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit profile' });
  await sheet.getByLabel('Display name').fill('Somebody else');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Ida', exact: true })).toBeVisible();
  // Save keeps it.
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(sheet.getByLabel('Display name')).toHaveValue('Ida');
  await sheet.getByLabel('Display name').fill('Ida Maria');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ida Maria' })).toBeVisible();
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Family');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Ida Maria (you)')).toBeVisible();
});

test('FR-ACC-004: changing the password needs the current one', async ({ page, browser }) => {
  const email = await signUp(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Password' }).click();
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await page.getByLabel('Current password').fill('not my password');
  await page.getByLabel('New password', { exact: true }).fill('a brand new passphrase');
  await page.getByLabel('Repeat new password').fill('a brand new passphrase');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('That’s not your current password.')).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password changed. You’ve been signed out on your other devices.')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  const origin = new URL(page.url()).origin;
  const headers = { origin };
  expect((await other.request.post(`${origin}/api/auth/sign-in`, { headers, data: { email, password: PASSWORD } })).status()).toBe(401);
  expect((await other.request.post(`${origin}/api/auth/sign-in`, { headers, data: { email, password: 'a brand new passphrase' } })).status()).toBe(200);
  await other.context().close();
  // This device stays signed in.
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('FR-ACC-005: add a passkey, see it, and remove it', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await signUp(page);
  await openSettings(page);
  await page.getByRole('button', { name: /^Passkeys/ }).click();
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(page.getByText('Passkey added. You can now sign in with Face ID.')).toBeVisible();
  await expect(page.getByText(/^Added /)).toHaveCount(1);

  await page.getByRole('button', { name: 'Remove' }).click();
  await confirmSheet(page, 'Remove');
  await expect(page.getByText(/^Added /)).toHaveCount(0);
  // A removed passkey no longer works.
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await confirmSheet(page, 'Sign out');
  await page.getByRole('button', { name: 'Use Face ID (passkey)' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
});

test('FR-ACC-001: deleting one\'s account, after asking, signs out for good', async ({ page }) => {
  const email = await signUp(page, 'Ida');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe' });
  await openSettings(page);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('You can’t undo this.');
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
  await openSettings(page);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await confirmSheet(page, 'Delete account');
  await expect(page.getByRole('alert')).toContainText('First make someone else admin of: Family.');
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible();
  await ben.close();
});

test('FR-ACC-008: the email address is changed with a code sent to the new one', async ({ page }) => {
  const email = await signUp(page);
  const next = newEmail();
  await openSettings(page);
  await page.getByRole('button', { name: /^Email/ }).click();
  await expect(page.getByRole('heading', { name: 'Change email' })).toBeVisible();
  await expect(page.getByText(`Your address now: ${email}`)).toBeVisible();
  // Its own address is refused with a reason.
  await page.getByLabel('New email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('That’s already your address.')).toBeVisible();
  await page.getByLabel('New email').fill(next);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('group', { name: 'Code' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Send a new code in/ })).toBeDisabled();
  const code = await codeFor(next);
  // A wrong code says so and clears the boxes; the right one is sent once complete.
  await page.getByLabel('Digit 1 of 6').pressSequentially(code === '000000' ? '111111' : '000000');
  await expect(page.getByText('This code is wrong or has expired.', { exact: false })).toBeVisible();
  await page.getByLabel('Digit 1 of 6').pressSequentially(code);
  await expect(page.getByText(`Email changed. From now on, sign in with ${next}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('button', { name: /^Email/ })).toContainText(next);
});
