import { expect, test, type Page } from '@playwright/test';
import { codeFor, invitationToken, newEmail } from './helpers.ts';

/** A Face ID-like device in the browser (Chromium's virtual authenticator). */
async function faceId(page: Page, verified = true) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: verified, automaticPresenceSimulation: true },
  });
}

async function signUpWithPasskey(page: Page, name: string): Promise<void> {
  const email = newEmail();
  await page.goto(`/join#${await invitationToken()}`);
  await page.getByRole('button', { name: 'Use Face ID (passkey)' }).click();
  await expect(page.getByText('You sign in with Face ID, without a password.')).toBeVisible();
  await expect(page.getByLabel('Password (at least 12 characters)')).toHaveCount(0);
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Digit 1 of 6')).toBeFocused();
  await page.keyboard.insertText(await codeFor(email));
}

test('FR-AUTH-008: sign up with a passkey, then sign in with Face ID without typing', async ({ page }) => {
  await faceId(page);
  await signUpWithPasskey(page, 'Pia');
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();

  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: 'Use Face ID (passkey)' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  const me = await page.request.get('/api/auth/session');
  expect((await me.json()) as object).toMatchObject({ user: { displayName: 'Pia' } });
});

test('FR-AUTH-008: if the passkey is not saved, the account is ready and the person can go on', async ({ page }) => {
  await faceId(page, false);
  await signUpWithPasskey(page, 'Ole');
  await expect(page.getByRole('heading', { name: 'Set up Face ID' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue without passkey' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
});

test('FR-AUTH-008: a device without a passkey for the app gets a clear answer', async ({ page }) => {
  await faceId(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Use Face ID (passkey)' }).click();
  // Nothing to choose: the device says no, the screen stays and nobody is signed in.
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
});

test('FR-AUTH-004: a failed return from Google is explained once, and the address cleaned', async ({ page }) => {
  await page.goto('/?error=signup_disabled');
  await expect(page.getByText('There is no account for this Google address yet.', { exact: false })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});
