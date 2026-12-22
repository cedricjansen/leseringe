import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { codeFor, confirmSheet, invitationToken, inviteLink, newEmail, PASSWORD, signUp } from './helpers.ts';

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext(devices['iPhone 15']);
  return context.newPage();
}

/** Creates a group as a new admin and returns an invitation link made in its settings. */
async function groupWithLink(page: Page, name: string): Promise<string> {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await page.getByLabel('Group name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create invitation link' }).click();
  const link = await inviteLink(page);
  expect(link).toMatch(/\/join#[A-Za-z0-9_-]{43}$/);
  await expect(page.getByText('Link until')).toBeVisible();
  return link;
}

test('FR-AUTH-006: without an invitation link nobody can create an account', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('New here? You need an invitation link from a group.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create an account' })).toHaveCount(0);
});

test('FR-RBAC-005, FR-AUTH-002: an admin invites; the new person signs up and is in the group', async ({ page, browser }) => {
  const link = await groupWithLink(page, 'Family');

  const guest = await newPage(browser);
  const email = newEmail();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: 'You are invited' })).toBeVisible();
  await expect(guest.getByText('Join “Family” and read around the world.')).toBeVisible();
  await guest.getByRole('button', { name: 'Sign up with email' }).click();
  await guest.getByLabel('Display name').fill('Ben');
  await guest.getByLabel('Email').fill(email);
  await guest.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await guest.getByLabel('Repeat new password').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Continue' }).click();
  await expect(guest.getByLabel('Digit 1 of 6')).toBeFocused();
  await guest.keyboard.insertText(await codeFor(email));
  await expect(guest.getByRole('button', { name: 'Switch group, now Family' })).toBeVisible();
  // Her row in the list; her name is also a choice in the journey widget (FR-STATS-003).
  await expect(guest.getByRole('button', { name: /^Ada Admin/ })).toBeVisible();
  await expect(guest.getByText('Ben (you)')).toBeVisible();

  // The admin sees who joined, and can remove them.
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('1 person joined')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await confirmSheet(page, 'Remove');
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await guest.context().close();
});

test('FR-AUTH-011: someone with an account joins with it', async ({ page, browser }) => {
  const link = await groupWithLink(page, 'Book Club');
  const member = await newPage(browser);
  await signUp(member, 'Cleo');
  await member.goto(link);
  await expect(member.getByText('Join “Book Club” with your account.')).toBeVisible();
  await member.getByRole('button', { name: 'Join group' }).click();
  await expect(member.getByRole('button', { name: 'Switch group, now Book Club' })).toBeVisible();
  await expect(member.getByText('Cleo (you)')).toBeVisible();
  await member.context().close();
});

test('FR-RBAC-005: one link per group; a new one or revoking stops the old at once', async ({ page, browser }) => {
  const old = await groupWithLink(page, 'Closed');
  // A second tap asks first, in the app itself (the browser's own dialog may never show on
  // iPhone); "Cancel" keeps the current link.
  await page.getByRole('button', { name: 'New link' }).tap();
  await expect(page.getByRole('alertdialog')).toContainText('The current one stops working at once.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).tap();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await inviteLink(page)).toBe(old);
  // Confirmed, it makes a new link instead of adding one.
  await page.getByRole('button', { name: 'New link' }).tap();
  await confirmSheet(page, 'New link');
  await expect(page.getByRole('button', { name: 'Show link' })).toBeVisible();
  // The new link can take a moment to replace the old one on the screen.
  await expect.poll(() => inviteLink(page)).not.toBe(old);
  await expect(page.getByText('Link until')).toHaveCount(1);
  const link = await inviteLink(page);

  const before = await newPage(browser);
  await before.goto(old);
  await expect(before.getByText('This invitation link has expired or was revoked.')).toBeVisible();
  await before.context().close();

  await page.getByRole('button', { name: 'Revoke' }).tap();
  await confirmSheet(page, 'Revoke');
  await expect(page.getByText('Link until')).toHaveCount(0);

  const guest = await newPage(browser);
  await guest.goto(link);
  await expect(guest.getByText('This invitation link has expired or was revoked.')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Create an account' })).toHaveCount(0);
  await guest.context().close();
});

test('FR-RBAC-003: the first admin signs up with the one-use admin link', async ({ page }) => {
  await page.goto(`/join#${await invitationToken()}`);
  await expect(page.getByText('Create the first account of Leseringe. It becomes the app admin.')).toBeVisible();
});

test('NFR-UX-008: the invitation is offered as Share, Copy and a QR code; the link itself only on request', async ({ page }) => {
  await page.addInitScript(() => {
    // Copying is checked without the device's clipboard.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => Promise.resolve(void ((window as unknown as { copied: string }).copied = text)) } });
  });
  await signUp(page, 'Ada');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Readers');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create invitation link' }).click();

  const actions = page.getByRole('group', { name: 'New invitation link' });
  await expect(actions.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'QR code' })).toBeVisible();
  // No raw link until asked for.
  await expect(page.getByLabel('Invitation link', { exact: true })).toHaveCount(0);

  await actions.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(copied).toMatch(/\/join#[A-Za-z0-9_-]{43}$/);
  expect(await inviteLink(page)).toBe(copied);

  await actions.getByRole('button', { name: 'QR code' }).click();
  const sheet = page.getByRole('dialog', { name: 'QR code' });
  await expect(sheet.getByRole('img', { name: 'QR code of the invitation link' })).toBeVisible();
  const qr = await sheet.locator('svg.qr').boundingBox();
  expect(qr?.width).toBeGreaterThanOrEqual(200);
});
