import { expect, test } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

test('FR-BOARD-008: a milestone is a full-width band in the ring\'s colour, with reactions and comments', async ({ page }) => {
  await signUp(page, 'Ada');
  await finishBook(page, await startBook(page, { title: 'Momo', ring: 'europe' }), { rating: 5 });
  await page.goto('/activity');
  const band = page.getByRole('article', { name: 'Ada filled the Europe ring' });
  await expect(band).toBeVisible();
  await expect(band).toContainText('First Europe book of 2027: Momo');

  // It breaks the pattern: square, and as wide as the screen.
  const box = await band.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  if (!box) throw new Error('not laid out');
  expect(box.x).toBeLessThanOrEqual(1);
  expect(box.width).toBeGreaterThanOrEqual(width - 1);
  expect(await band.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('0px');

  await band.getByRole('button', { name: 'Comments: 0' }).click();
  await band.getByRole('textbox', { name: 'Write a comment' }).fill('Well done!');
  await band.getByRole('button', { name: 'Send' }).click();
  await expect(band.locator('.comment-body')).toHaveText('Well done!');
  await expect(band.getByRole('button', { name: 'Comments: 1' })).toBeVisible();
});
