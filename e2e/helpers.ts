import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';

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

/** Creates an account through the API; the page's browser is then signed in. */
export async function signUp(page: Page, name = 'Anna'): Promise<string> {
  const email = newEmail();
  const origin = new URL(page.url() === 'about:blank' ? 'http://127.0.0.1:4317' : page.url()).origin;
  const headers = { origin };
  const requested = await page.request.post('/api/auth/sign-up/code', { headers, data: { email, language: 'en' } });
  if (requested.status() !== 202) throw new Error(`Code request failed: ${String(requested.status())} ${await requested.text()}`);
  const code = await codeFor(email);
  const response = await page.request.post('/api/auth/sign-up', { headers, data: { email, code, displayName: name, password: PASSWORD, language: 'en' } });
  if (response.status() !== 201) throw new Error(`Sign-up failed: ${String(response.status())}`);
  return email;
}
