import { expect, test } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

test('FR-BOARD-008: a milestone is a full-width band in the ring\'s colour, with reactions but no comments', async ({ page }) => {
  await signUp(page, 'Ada');
  await finishBook(page, await startBook(page, { title: 'Momo', ring: 'europe' }), { rating: 5 });
  await page.goto('/activity');
  const band = page.getByRole('article', { name: 'Ada filled their first ring' });
  await expect(band).toBeVisible();
  // About the rings only: which ring and the season, not the book.
  await expect(band).toContainText('Europe · Season 2027');
  await expect(band).not.toContainText('Momo');

  // It breaks the pattern: square, and as wide as the screen.
  const box = await band.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  if (!box) throw new Error('not laid out');
  expect(box.x).toBeLessThanOrEqual(1);
  expect(box.width).toBeGreaterThanOrEqual(width - 1);
  expect(await band.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('0px');

  // The shine sweeps over the whole band, its reactions included.
  const shine = await band.locator('.shine').boundingBox();
  expect(shine?.height).toBeCloseTo(box.height, 0);
  // Reactions, but no comments (owner's decision).
  await expect(band.getByRole('button', { name: /^Comments/ })).toHaveCount(0);
  await band.getByRole('button', { name: 'Add reaction' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add reaction' });
  await sheet.getByRole('group', { name: 'Common reactions' }).getByText('👏').click();
  await expect(band.getByRole('button', { name: '👏 1: You' })).toHaveAttribute('aria-pressed', 'true');
});
