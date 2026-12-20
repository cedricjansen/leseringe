import { expect, test } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

test('FR-BOARD-008: a milestone is a full-width band in the ring\'s colour, with reactions and comments', async ({ page }) => {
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
  // The comment bubble sits in the middle of its button, in line with the reaction button.
  const bubble = band.getByRole('button', { name: 'Comments: 0' });
  const sides = await bubble.evaluate((el) => {
    const b = el.getBoundingClientRect();
    const i = el.querySelector('svg')?.getBoundingClientRect();
    const r = el.parentElement?.querySelector('.reacts')?.getBoundingClientRect();
    return i && r ? { left: i.left - b.left, right: b.right - i.right, top: b.top - r.top, height: b.height - r.height } : null;
  });
  expect(sides).toEqual({ left: sides?.right, right: sides?.left, top: 0, height: 0 });
  await band.getByRole('button', { name: 'Comments: 0' }).click();
  await band.getByRole('textbox', { name: 'Write a comment' }).fill('Well done!');
  await band.getByRole('button', { name: 'Send' }).click();
  await expect(band.locator('.comment-body')).toHaveText('Well done!');
  await expect(band.getByRole('button', { name: 'Comments: 1' })).toBeVisible();
});
