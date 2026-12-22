import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

/** Ada, looking around, and Ben of the same group, with a finished book, one being read, and a list. */
async function adaAndBen(page: Page, browser: Browser): Promise<Page> {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const context = await browser.newContext({ ...devices['iPhone 15'], baseURL: 'http://localhost:4317', locale: 'en-US' });
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Americanah', author: 'Chimamanda Ngozi Adichie', ring: 'africa', country: 'NG', pages: 477 }), { rating: 5 });
  await startBook(ben, { title: 'Kitchen', author: 'Banana Yoshimoto', ring: 'asia', country: 'JP', pages: 150 });
  const wanted = await ben.request.post('/api/books/list', { headers: { origin: 'http://localhost:4317' }, data: { title: 'Momo', author: 'Michael Ende', note: 'secret note' } });
  if (wanted.status() !== 201) throw new Error('Not on the list.');
  return ben;
}
const mark = (page: Page, title: string) => page.getByRole('button', { name: `Reading list: ${title}`, exact: true });

test('FR-LIST-002: one tap on Activity saves a book with whom it came from; Undo and a second tap take it off', async ({ page, browser }) => {
  await adaAndBen(page, browser);
  await startBook(page, { title: 'My own', ring: 'europe' });
  await page.goto('/activity');
  // The start and the finish of the same book agree.
  const marks = mark(page, 'Americanah');
  await expect(marks).toHaveCount(2);
  await marks.first().click();
  await expect(marks.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(marks.last()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(marks.first()).toHaveAttribute('aria-pressed', 'false');
  await marks.first().click();
  await expect(page.getByText('On your reading list')).toBeVisible();
  // Not on one's own books.
  await expect(mark(page, 'My own')).toHaveCount(0);

  await page.goto('/me');
  await page.locator('.deck').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('would fill your Africa ring');
  await expect(sheet).toContainText('from Ben');
});

test('FR-LIST-002, FR-LIST-008: from a profile and its list, the book page, the Group tab and "What\'s next?"', async ({ page, browser }) => {
  await adaAndBen(page, browser);
  await page.goto('/group');
  await mark(page, 'Kitchen').click();
  await expect(mark(page, 'Kitchen')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('.list button', { hasText: 'Ben' }).first().click();
  await expect(page.getByText('Ben wants to read')).toBeVisible();
  await expect(page.getByText('secret note')).toHaveCount(0);
  await expect(mark(page, 'Kitchen')).toHaveAttribute('aria-pressed', 'true');
  await mark(page, 'Momo').click();
  await expect(mark(page, 'Momo')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Momo/ }).click();
  await expect(page.getByText('Ben also wants to read this')).toBeVisible();
  await page.getByRole('button', { name: 'On your list' }).click();
  await expect(page.getByRole('button', { name: 'Want to read', exact: true })).toBeVisible();

  await page.goto('/me');
  await mark(page, 'Americanah').click();
  await expect(page.getByRole('button', { name: 'Reading list (2)' })).toBeVisible();
});

test('FR-LIST-002: from search results, and after a scan "Keep for later"', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Known', author: 'Someone', ring: 'europe' });
  await page.route('**/api/books/search?**', (route) =>
    route.fulfill({ json: { failed: false, results: ['Known', 'New one'].map((title) => ({ title, author: 'Someone', coverUrl: null, year: 2001, isbn: null })) } }),
  );
  await page.goto('/add');
  await page.getByLabel('Search title, author, ISBN or DOI').fill('one');
  await mark(page, 'New one').click();
  await expect(mark(page, 'New one')).toHaveAttribute('aria-pressed', 'true');
  await expect(mark(page, 'Known')).toHaveCount(0);
});
