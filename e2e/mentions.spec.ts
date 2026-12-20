import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-COMMENT-008: @ offers the people who can see the entry; the mention is highlighted and opens the profile', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const cleo = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await cleo.goto('/');
  await signUp(cleo, 'Cleo', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia' }), { rating: 5 });

  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  await entry.getByRole('button', { name: 'Comments: 0' }).click();
  const field = entry.getByRole('textbox', { name: 'Write a comment' });
  // The field shows as a bubble on the white card, not white on white.
  const background = await field.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background).not.toBe('rgb(255, 255, 255)');

  await field.click();
  await field.pressSequentially('Ask @Cl');
  const offered = entry.getByRole('listbox', { name: 'Mention someone' });
  // Only Cleo: not Ada herself, and Ben's name does not start with "Cl".
  await expect(offered.getByRole('option')).toHaveCount(1);
  await expect(offered.getByRole('button', { name: 'Cleo', exact: true })).toBeVisible();
  await offered.getByRole('button', { name: 'Cleo' }).click();
  await expect(field).toHaveValue('Ask @Cleo ');
  await field.pressSequentially('about it, not @Ben');
  await entry.getByRole('button', { name: 'Send' }).click();

  // Only the chosen name is a mention; typed "@Ben" stays text.
  const body = entry.locator('.comment-body').first();
  await expect(body).toHaveText('Ask @Cleo about it, not @Ben');
  await expect(body.getByRole('button')).toHaveText(['@Cleo']);

  await page.evaluate(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 40;
  });
  await body.getByRole('button', { name: '@Cleo' }).click();
  await expect(page.getByRole('heading', { name: 'Cleo' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Activity' }).click();
  await expect(body).toBeVisible();

  // Cleo sees herself mentioned, highlighted.
  await cleo.goto('/activity');
  const hers = cleo.getByRole('article').filter({ hasText: 'Ben finished' });
  await hers.getByRole('button', { name: 'Comments: 1' }).click();
  await expect(hers.locator('.comment-body .mention')).toHaveText('@Cleo');
  await ben.context().close();
  await cleo.context().close();
});
