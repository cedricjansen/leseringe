import { expect, test } from '@playwright/test';
import { codeFor, invitationToken, newEmail, PASSWORD, signUp } from './helpers.ts';

test('FR-AUTH-001, FR-AUTH-002: sign up with name, email and password, confirmed by an emailed code', async ({ page }) => {
  const email = newEmail();
  // FR-AUTH-006: through an invitation link; the token leaves the address bar at once.
  await page.goto(`/join#${await invitationToken()}`);
  await expect(page.getByRole('heading', { name: 'You are invited' })).toBeVisible();
  expect(page.url()).not.toContain('#');
  await page.getByRole('button', { name: 'Sign up with email' }).click();
  await page.getByLabel('Display name').fill('Clara');
  await page.getByLabel('Email').fill(email);
  // FR-AUTH-012: the rule shows before typing; the button waits for a long enough password, typed twice.
  const continueButton = page.getByRole('button', { name: 'Continue' });
  await expect(page.getByText('At least 12 characters')).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('short');
  await page.getByLabel('Repeat new password').fill('short');
  await expect(continueButton).toBeDisabled();
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repeat new password').fill(`${PASSWORD}x`);
  await expect(page.getByText('The passwords don’t match yet.')).toBeVisible();
  await expect(continueButton).toBeDisabled();
  // Show/hide on each field.
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByLabel('Repeat new password').fill(PASSWORD);
  await expect(page.getByText('The passwords match.')).toBeVisible();
  await continueButton.click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // NFR-SEC-007: a new code only after 120 seconds; the link counts down until then.
  await expect(page.getByRole('button', { name: /^Send a new code in [12]:\d\d$/ })).toBeDisabled();
  // Six boxes; typing moves on by itself, and a complete code is sent without a tap.
  await expect(page.getByLabel('Digit 1 of 6')).toBeFocused();
  const code = await codeFor(email);
  const wrong = code === '000000' ? '111111' : '000000';
  await page.keyboard.type(wrong);
  await expect(page.getByRole('alert')).toContainText('wrong or has expired');
  // The boxes are cleared after a wrong code. A whole code inserted at once, as the iPhone's
  // keyboard suggestion from Mail does, fills all boxes and is sent.
  await expect(page.getByLabel('Digit 1 of 6')).toBeFocused();
  await page.keyboard.insertText(code);
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();

  // FR-AUTH-010: still signed in when the app opens again.
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
});

test('sign in with email and password, with a clear message for a wrong password', async ({ page }) => {
  const email = await signUp(page);
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
});

test('FR-AUTH-007: reset a forgotten password with an emailed code', async ({ page }) => {
  const email = await signUp(page);
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  // The step before has the same heading: wait for the code boxes, not the heading.
  await expect(page.getByLabel('Digit 1 of 6')).toBeFocused();
  await page.keyboard.type(await codeFor(email));
  // A complete code moves on to the new password.
  await expect(page.getByLabel('New password', { exact: true })).toBeFocused();
  await page.keyboard.type('my brand new passphrase');
  await expect(page.getByRole('button', { name: 'Save and sign in' })).toBeDisabled();
  await page.getByLabel('Repeat new password').fill('my brand new passphrase');
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
});
