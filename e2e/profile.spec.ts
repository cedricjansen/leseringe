import { devices, expect, test } from '@playwright/test';
import { confirmSheet, finishBook, signUp, startBook } from './helpers.ts';

test('FR-BOOK-004, FR-BOOK-006, FR-RING-002, FR-PROF-001: finish a book with stars and a review; its ring fills', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Things Fall Apart', author: 'Chinua Achebe', ring: 'africa' });
  await page.goto('/me');
  await expect(page.getByRole('img', { name: '0 of 5 rings filled' })).toBeVisible();
  await expect(page.getByText(/· 0\/5 rings filled/)).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: /Things Fall Apart/ }).click();

  await page.getByRole('button', { name: '4 stars' }).click();
  await expect(page.getByRole('button', { name: '4 stars' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Short review (optional)').fill('A classic.');
  await page.getByRole('button', { name: 'Mark as finished' }).click();

  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();
  const finished = page.getByRole('main').getByRole('button', { name: /Things Fall Apart/ });
  await expect(finished).toContainText('“A classic.”');
  await expect(finished.getByRole('img', { name: '4 stars' })).toBeVisible();
  // FR-STATUS-003: nothing being read any more, so Me offers the next book.
  await expect(page.getByRole('region', { name: "What's next?" })).toBeVisible();
});

test('FR-BOOK-006: finishing works with neither stars nor review', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Quiet Book', ring: 'oceania' });
  await page.goto('/me');
  await page.getByRole('main').getByRole('button', { name: /Quiet Book/ }).click();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
});

test('FR-BOOK-008, FR-RING-004: edit, un-finish and delete one\'s own book', async ({ page }) => {
  await signUp(page);
  const first = await startBook(page, { title: 'Typo Titel', ring: 'europe' });
  await finishBook(page, first, { rating: 2 });
  const second = await startBook(page, { title: 'Second Europe', ring: 'europe' });
  await finishBook(page, second);
  await page.goto('/me');
  // Two books for one ring: both kept, the ring counts once.
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: /Typo Titel/ }).click();
  await page.getByLabel('Title').fill('Correct Title');
  await page.getByRole('button', { name: '5 stars' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('main').getByRole('button', { name: /Correct Title/ }).getByRole('img', { name: '5 stars' })).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: /Correct Title/ }).click();
  await page.getByRole('button', { name: 'Mark as not finished' }).click();
  await confirmSheet(page, 'Mark as not finished');
  // Back to "Reading now"; the other book keeps the ring filled.
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: /Second Europe/ }).click();
  await page.getByRole('button', { name: 'Delete book' }).click();
  await confirmSheet(page, 'Delete book');
  await expect(page.getByRole('main').getByRole('button', { name: /Second Europe/ })).toHaveCount(0);
  await expect(page.getByText(/· 0\/5 rings filled/)).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Correct Title/ })).toBeVisible();
});

test('FR-PROF-001, NFR-UI-003: group members show their dots and open their profile', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Book Club');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create invitation link' }).click();
  const link = (await page.getByLabel('New invitation link').textContent()) ?? '';

  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const book = await startBook(ben, { title: 'Pachinko', ring: 'asia' });
  await finishBook(ben, book, { rating: 5, review: 'Wonderful' });
  await startBook(ben, { title: 'Next One', ring: 'americas' });

  await page.goto('/group');
  const row = page.getByRole('main').getByRole('button', { name: /^Ben/ });
  await expect(row.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { name: 'Ben' })).toBeVisible();
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.locator('b', { hasText: 'Pachinko' })).toBeVisible();
  await expect(page.getByText('“Wonderful”')).toBeVisible();
  await expect(page.locator('b', { hasText: 'Next One' })).toBeVisible();
  // Someone else's books cannot be opened or changed.
  await expect(page.getByRole('main').getByRole('button', { name: /Pachinko/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to Book Club' }).click();
  await expect(page.getByRole('main').getByRole('button', { name: /^Ben/ })).toBeVisible();
  await ben.context().close();
});
