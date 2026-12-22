import { expect, test, type Page } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

/** Finishes the book being read from the row above the tab bar. */
async function finishHere(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Reading now: / }).click();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
}

const filled = async (page: Page, rings: readonly string[]) => {
  for (const ring of rings) await finishBook(page, await startBook(page, { title: `A book of ${ring}`, ring }));
};

test('FR-PROF-005: a finished book lands on the shelf and its ring in its place; once, and without taking a touch', async ({ page }) => {
  await signUp(page);
  await filled(page, ['europe']);
  const id = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  await page.goto('/activity');
  await finishHere(page);
  const party = page.locator('.party');
  await expect(party).toHaveAttribute('data-moment', 'new');
  await expect(party).toHaveCSS('pointer-events', 'none');
  // Until they arrive, the ring is grey and the place on the shelf empty.
  const cover = page.locator(`[data-book="${id}"] .cover`);
  await expect(cover).toBeHidden();
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(cover).toBeVisible();
  await expect(page.getByRole('img', { name: '2 of 5 rings filled' })).toBeVisible();
  await expect(page.locator('.stats dd').first()).toHaveText('2');
  // No milestone, no words; and it ends by itself.
  await expect(page.locator('.party-words')).toHaveCount(0);
  await expect(party).toHaveCount(0);
  // The page moved to show the shelf, but the tab bar did not tuck in for it (NFR-UI-005).
  await expect(page.locator('.app')).not.toHaveClass(/collapsed/);
  await expect(page.getByRole('button', { name: 'Add, pick your next book' })).toBeVisible();
  // Once per finish: not on the next visit.
  const tabs = page.getByRole('navigation', { name: 'Screens' });
  await tabs.getByRole('button', { name: 'Group' }).click();
  await tabs.getByRole('button', { name: 'Me', exact: true }).click();
  await expect(cover).toBeVisible();
  await expect(party).toHaveCount(0);
});

test('FR-PROF-005, FR-BOARD-008: all five rings get a bigger moment; a tap ends it and still does what it was meant for', async ({ page }) => {
  await signUp(page);
  await filled(page, ['europe', 'asia', 'africa', 'americas']);
  await startBook(page, { title: 'The Bone People', ring: 'oceania' });
  // Finished over the Me screen itself: the profile follows without a reload.
  await page.goto('/me');
  await expect(page.getByRole('img', { name: '4 of 5 rings filled' })).toBeVisible();
  await finishHere(page);
  const party = page.locator('.party');
  await expect(party).toHaveAttribute('data-moment', 'all');
  await expect(page.getByRole('status').filter({ hasText: 'All five rings!' })).toBeVisible();
  await expect(page.locator('.party-words')).toHaveCSS('opacity', '1');
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Group' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Group' })).toBeVisible();
  await expect(party).toHaveCount(0);
});

test('FR-PROF-005: a tap in the middle of it shows the result at once; a ring filled before stays filled', async ({ page }) => {
  await signUp(page);
  await filled(page, ['asia']);
  const id = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  await page.goto('/map');
  await finishHere(page);
  const party = page.locator('.party');
  await expect(party).toHaveAttribute('data-moment', 'full');
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.locator(`[data-book="${id}"] .cover`)).toBeHidden();
  await page.getByRole('heading', { level: 1, name: 'Me' }).dispatchEvent('pointerdown');
  await expect(party).toHaveCount(0);
  await expect(page.locator(`[data-book="${id}"] .cover`)).toBeVisible();
});

test('FR-PROF-005: with "reduce motion" nothing flies; a milestone says its words calmly', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page);
  const id = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  await page.goto('/activity');
  await finishHere(page);
  await expect(page.getByRole('status').filter({ hasText: 'First ring!' })).toBeVisible();
  await expect(page.locator(`[data-book="${id}"] .cover`)).toBeVisible();
  await expect(page.locator('.party-book')).toHaveCSS('opacity', '0');
  await expect(page.locator('.party')).toHaveCount(0);
});
