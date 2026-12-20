import { devices, expect, test } from '@playwright/test';
import { confirmSheet, finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-COMMENT-001, FR-COMMENT-002, FR-COMMENT-004, FR-COMMENT-006, FR-COMMENT-007: comment in place under an entry, reply, react, edit, delete', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia' }), { rating: 5 });

  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  // FR-COMMENT-007: the button opens the thread in place, without bringing up the keyboard.
  await entry.getByRole('button', { name: 'Comments: 0' }).click();
  const field = entry.getByRole('textbox', { name: 'Write a comment' });
  await expect(field).toBeVisible();
  await expect(field).not.toBeFocused();
  // The field takes the row; Send stays as wide as its word (it once took the whole row).
  const fieldBox = await field.boundingBox();
  const sendBox = await entry.getByRole('button', { name: 'Send' }).boundingBox();
  if (!fieldBox || !sendBox) throw new Error('not laid out');
  expect(fieldBox.width).toBeGreaterThan(sendBox.width * 2);
  expect(sendBox.width).toBeLessThan(120);
  // The comment bubble sits in the middle of its button, in line with the reaction button.
  const sides = await entry.getByRole('button', { name: /^Comments/ }).evaluate((el) => {
    const b = el.getBoundingClientRect();
    const i = el.querySelector('svg')?.getBoundingClientRect();
    const r = el.parentElement?.querySelector('.reacts')?.getBoundingClientRect();
    return i && r ? { left: Math.round(i.left - b.left), right: Math.round(b.right - i.right), top: Math.round(b.top - r.top), height: Math.round(b.height - r.height) } : null;
  });
  expect(sides).toEqual({ left: sides?.right, right: sides?.left, top: 0, height: 0 });
  await field.fill('Was it worth it?\nhttps://example.com');
  await entry.getByRole('button', { name: 'Send' }).click();
  await expect(entry.locator('.comment-body')).toHaveText('Was it worth it?\nhttps://example.com');
  // Links stay text.
  await expect(entry.locator('.comment-body a')).toHaveCount(0);
  await expect(entry.getByRole('button', { name: 'Comments: 1' })).toBeVisible();
  // Tapping again closes it.
  await entry.getByRole('button', { name: 'Comments: 1' }).click();
  await expect(field).toHaveCount(0);

  // Ben replies; the reply names what it answers. Reply brings the keyboard.
  await ben.goto('/activity');
  const his = ben.getByRole('article').filter({ hasText: 'Ben finished' });
  await his.getByRole('button', { name: 'Comments: 1' }).click();
  await his.getByRole('button', { name: 'Reply' }).click();
  await expect(his.getByRole('textbox', { name: 'Write a comment' })).toBeFocused();
  await expect(his.getByText('Replying to Ada')).toBeVisible();
  await his.getByRole('textbox', { name: 'Write a comment' }).fill('Absolutely.');
  await his.getByRole('button', { name: 'Send' }).click();
  await expect(his.getByRole('blockquote', { name: 'Answers Ada' }).or(his.locator('blockquote.answers'))).toContainText('Was it worth it?');
  // FR-COMMENT-006: reactions on comments.
  await his.locator('.comment').first().getByRole('button', { name: 'Add reaction' }).click();
  await ben.getByRole('dialog', { name: 'Add reaction' }).getByRole('group', { name: 'Common reactions' }).getByText('👍').click();
  await expect(his.locator('.comment').first().getByRole('button', { name: '👍 1: You' })).toBeVisible();

  // FR-COMMENT-004: Ada edits her comment, then deletes it; the reply keeps it as "Comment deleted".
  await page.reload();
  await entry.getByRole('button', { name: 'Comments: 2' }).click();
  const mine = entry.locator('.comment').first();
  await mine.getByRole('button', { name: 'Edit' }).click();
  await entry.getByRole('textbox', { name: 'Edit comment' }).fill('Was it good?');
  await entry.getByRole('button', { name: 'Save' }).click();
  await expect(mine).toContainText('Was it good?');
  await expect(mine).toContainText('edited');
  await mine.getByRole('button', { name: 'Delete' }).click();
  await confirmSheet(page, 'Delete');
  await expect(entry.locator('.comment').first()).toContainText('Comment deleted');
  await expect(entry.locator('.comment')).toHaveCount(2);
  // Ben cannot edit or delete Ada's comments; only his own.
  await ben.reload();
  await his.getByRole('button', { name: 'Comments: 1' }).click();
  await expect(his.getByRole('button', { name: 'Edit' })).toHaveCount(1);
  await ben.context().close();
});

test('FR-COMMENT-007, FR-COMMENT-003: the last two show first; the book page gathers the threads', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const book = await startBook(ben, { title: 'Momo', ring: 'europe' });
  await finishBook(ben, book, { rating: 4 });
  for (const body of ['One', 'Two', 'Three']) {
    const answer = await page.request.post(`/api/books/${book}/comments/finished`, { headers: { origin: 'http://localhost:4317' }, data: { body } });
    expect(answer.status()).toBe(201);
  }

  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  await entry.getByRole('button', { name: 'Comments: 3' }).click();
  await expect(entry.locator('.comment-body')).toHaveText(['Two', 'Three']);
  await entry.getByRole('button', { name: 'Show 1 earlier comment' }).click();
  await expect(entry.locator('.comment-body')).toHaveText(['One', 'Two', 'Three']);

  await page.getByRole('main').getByRole('button', { name: 'Momo', exact: true }).first().click();
  const thread = page.locator('.page-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread).toContainText('Ben · finished it');
  await expect(thread.locator('.comment-body')).toHaveText(['One', 'Two', 'Three']);
  await ben.context().close();
});
