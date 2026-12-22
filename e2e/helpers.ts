import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

/** Where the test server writes mails (config/app.test.yaml). */
const OUTBOX = resolve(import.meta.dirname, '..', '.outbox', 'test');
export const PASSWORD = 'a long test passphrase';

/**
 * An address no other test uses, also across parallel workers: a reused address would have to
 * wait 120 seconds for its next code (NFR-SEC-007).
 */
export function newEmail(): string {
  return `e2e-${randomUUID()}@example.org`;
}

/** Waits for the code mailed to an address and removes the mail. */
export async function codeFor(email: string): Promise<string> {
  // Up to 15 seconds: with tests in parallel, sending can take a few seconds.
  for (let i = 0; i < 300; i++) {
    let files: string[] = [];
    try {
      files = readdirSync(OUTBOX);
    } catch {
      // Not created yet.
    }
    for (const file of files) {
      let mail: { to: string; text: string };
      try {
        mail = JSON.parse(readFileSync(join(OUTBOX, file), 'utf8')) as { to: string; text: string };
      } catch {
        // Taken by another worker meanwhile, or not completely written yet.
        continue;
      }
      if (mail.to === email) {
        rmSync(join(OUTBOX, file), { force: true });
        return /\b(\d{6})\b/.exec(mail.text)?.[1] ?? '';
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`No mail to ${email}`);
}

/**
 * FR-AUTH-006, FR-RBAC-003: an account needs an invitation link. Made with the first admin's
 * command, so test accounts start in no group.
 */
export async function invitationToken(): Promise<string> {
  const output = execFileSync(process.execPath, ['scripts/invite-admin.ts'], {
    cwd: resolve(import.meta.dirname, '..'),
    // The browser tests' database (see playwright.config.ts).
    env: { ...process.env, DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgres://postgres@127.0.0.1:55432/olympic_reading' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return Promise.resolve(output.trim());
}

/** Creates an account through the API; the page's browser is then signed in. */
export async function signUp(page: Page, name = 'Anna', link?: string): Promise<string> {
  const email = newEmail();
  // A group's invitation link (…/join#token) joins that group; without one, a one-use admin link.
  const invitation = link ? (new URL(link).hash.slice(1) || link) : await invitationToken();
  const origin = new URL(page.url() === 'about:blank' ? 'http://localhost:4317' : page.url()).origin;
  const headers = { origin };
  const requested = await page.request.post('/api/auth/sign-up/code', { headers, data: { email, language: 'en', invitation } });
  if (requested.status() !== 202) throw new Error(`Code request failed: ${String(requested.status())} ${await requested.text()}`);
  const code = await codeFor(email);
  const response = await page.request.post('/api/auth/sign-up', { headers, data: { email, code, displayName: name, password: PASSWORD, language: 'en', invitation } });
  if (response.status() !== 201) throw new Error(`Sign-up failed: ${String(response.status())}`);
  return email;
}

const COUNTRY_OF: Readonly<Record<string, string>> = { europe: 'DE', asia: 'JP', africa: 'NG', oceania: 'NZ', americas: 'CO' };

/** Starts a book through the API, as the page's signed-in user; returns its id. Country and pages are filled in where a test does not care. */
export async function startBook(page: Page, book: { title: string; ring: string; author?: string; country?: string; pages?: number }): Promise<string> {
  const response = await page.request.post('/api/books', { headers: { origin: 'http://localhost:4317' }, data: { country: COUNTRY_OF[book.ring], pages: 300, ...book } });
  if (response.status() !== 201) throw new Error(`Book not started: ${String(response.status())}`);
  return ((await response.json()) as { book: { id: string } }).book.id;
}

/** Finishes a book through the API. */
export async function finishBook(page: Page, bookId: string, body: { rating?: number; review?: string } = {}): Promise<void> {
  const response = await page.request.post(`/api/books/${bookId}/finish`, { headers: { origin: 'http://localhost:4317' }, data: body });
  if (response.status() !== 200) throw new Error(`Book not finished: ${String(response.status())}`);
}

/** Answers the app's own confirmation sheet; its button carries the action's name. */
export async function confirmSheet(page: Page, action: string): Promise<void> {
  await page.getByRole('alertdialog').getByRole('button', { name: action, exact: true }).click();
}

/** Makes a group (in the "New group" sheet when one exists) and returns its invitation link. */
export async function groupLink(page: Page, name: string): Promise<string> {
  await page.goto('/group');
  // With a group already, a new one is made in the "New group" sheet.
  const newGroup = page.getByRole('button', { name: 'New group' });
  await expect(newGroup.or(page.getByLabel('Group name'))).toBeVisible();
  if (await newGroup.isVisible()) await newGroup.click();
  await page.getByLabel('Group name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create invitation link' }).click();
  return inviteLink(page);
}

/** NFR-UX-008: the new invitation link, shown on request ("Show link"). */
export async function inviteLink(page: Page): Promise<string> {
  const show = page.getByRole('button', { name: 'Show link' });
  const hide = page.getByRole('button', { name: 'Hide link' });
  await expect(show.or(hide)).toBeVisible();
  if (await show.isVisible()) await show.click();
  return (await page.getByLabel('Invitation link', { exact: true }).textContent()) ?? '';
}

/** FR-ACC-007: the Settings screen, behind the gear on Me. */
export async function openSettings(page: Page): Promise<void> {
  await page.goto('/me');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByText('Account', { exact: true })).toBeVisible();
}

/** FR-ACC-002: signs out from Settings, confirming. */
export async function signOutHere(page: Page): Promise<void> {
  await openSettings(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await confirmSheet(page, 'Sign out');
}
