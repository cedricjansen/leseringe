import { expect, test } from '@playwright/test';
import { openSettings, signUp } from './helpers.ts';

test('NFR-UI-010, NFR-UX-007, NFR-UI-014: section headers are titles, not capitals; rows are roomy; settings rows carry icons, destructive ones not', async ({ page }) => {
  await signUp(page);
  await openSettings(page);
  const headers = page.locator('.section-title');
  await expect(headers.first()).toBeVisible();
  for (const header of await headers.all()) await expect(header).toHaveCSS('text-transform', 'none');
  for (const row of await page.locator('.list .row').all()) {
    const box = await row.boundingBox();
    if (box) expect(box.height).toBeGreaterThanOrEqual(52);
  }
  // Each settings row has its icon; the row's text names it, so the icon is hidden from screen readers.
  for (const name of ['Password', 'Passkeys']) {
    const icon = page.getByRole('button', { name }).locator('.row-icon');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
  }
  // NFR-UI-014: sign out and delete are red text, centred, without an icon.
  for (const name of ['Sign out', 'Delete account']) {
    const row = page.getByRole('button', { name });
    await expect(row.locator('.row-icon')).toHaveCount(0);
    await expect(row).toHaveCSS('justify-content', 'center');
  }
});
