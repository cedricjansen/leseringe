import { expect, test, type Page } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

const headers = { origin: 'http://localhost:4317' };
/** Puts a book on the page's user's list through the API. */
async function want(page: Page, book: { title: string; author?: string; ring?: string; country?: string; pages?: number; note?: string }): Promise<void> {
  const response = await page.request.post('/api/books/list', { headers, data: book });
  if (response.status() !== 201) throw new Error(`Not on the list: ${String(response.status())}`);
}
const upNext = (page: Page) => page.getByRole('region', { name: 'Up next' });

test('FR-LIST-001, FR-LIST-003: "Up next" starts empty; a title alone goes on the list, with a note', async ({ page }) => {
  await signUp(page);
  await page.route('**/api/books/search?**', (route) => route.fulfill({ json: { failed: false, results: [] } }));
  await page.goto('/me');
  await expect(upNext(page)).toContainText('Save books you want to read here.');
  await upNext(page).getByRole('button', { name: 'Add a book' }).click();

  // The words as they are, in one tap.
  await page.getByLabel('Search title, author, ISBN or DOI').fill('octopus book');
  await page.getByRole('button', { name: /^Save for later/ }).click();
  await expect(page.getByText('On your reading list')).toBeVisible();
  // Or on the form, which asks for nothing but the title.
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await expect(page.getByRole('button', { name: 'For later', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Which ring does it count for?')).toHaveCount(0);
  await page.getByLabel('Title', { exact: true }).fill('Der Schwarm');
  await page.getByLabel('Note', { exact: true }).fill('Dad has a copy');
  await page.getByRole('button', { name: 'Save for later', exact: true }).click();
  await expect(page.getByRole('region', { name: 'From your reading list' }).getByRole('button')).toHaveCount(3);

  await page.goto('/me');
  await expect(upNext(page)).toContainText('Der Schwarm');
  await expect(upNext(page)).toContainText('Dad has a copy');
  await upNext(page).getByRole('button', { name: /^Next/ }).click();
  await expect(upNext(page).getByRole('button', { name: 'octopus book' })).toBeVisible();
});

test('FR-LIST-004: "Start" fills in what is known; the started book leaves the list', async ({ page }) => {
  await signUp(page);
  await want(page, { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia', country: 'KR', pages: 490 });
  await page.route('**/api/books/details?**', (route) => route.fulfill({ json: { details: {} } }));
  await page.goto('/me');
  await upNext(page).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByLabel('Pages', { exact: true })).toHaveValue('490');
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByText('“Pachinko” is in “Reading now”.', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: 'From your reading list' })).toHaveCount(0);
  await page.goto('/me');
  await expect(upNext(page)).toContainText('Save books you want to read here.');
});

test('FR-LIST-005, FR-LIST-006: filters, ticking off with Undo, taking off with Undo, and a book that counts', async ({ page }) => {
  await signUp(page);
  await finishBook(page, await startBook(page, { title: 'Austerlitz', ring: 'europe' }));
  await want(page, { title: 'Kitchen', author: 'Banana Yoshimoto', ring: 'asia', country: 'JP', pages: 150 });
  await want(page, { title: 'Momo', author: 'Michael Ende', ring: 'europe', country: 'DE', note: 'The turtle!' });
  await page.goto('/me');
  await page.getByRole('button', { name: 'Reading list (2)' }).click();
  const rows = page.locator('.reading-list .result-row');
  await expect(rows).toHaveCount(2);
  await page.getByRole('button', { name: 'Fills a ring' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('fills your Asia ring');
  await page.getByRole('button', { name: 'All', exact: true }).click();

  // Only ticked off, and back.
  await page.getByRole('button', { name: 'I’ve read it: Momo' }).click();
  await page.getByRole('button', { name: /^Just tick it off/ }).click();
  await expect(page.getByText('Read outside the challenge')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveCount(2);

  // Taken off, and back with its note.
  await rows.filter({ hasText: 'Momo' }).getByRole('button', { name: /^Momo/ }).click();
  await page.getByRole('button', { name: 'Remove from list' }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows.filter({ hasText: 'The turtle!' })).toHaveCount(1);

  // Counted: stars, then the ring is celebrated on the profile.
  await page.getByRole('button', { name: 'I’ve read it: Kitchen' }).click();
  await page.getByRole('button', { name: /^Count it for my rings/ }).click();
  await page.getByRole('button', { name: '5 stars' }).click();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByText('2027 · 2/5 rings filled')).toBeVisible();
  await expect(page.locator('.profile-shelf')).toContainText('Kitchen');
  await expect(page.getByRole('button', { name: 'Reading list (1)' })).toBeVisible();
});

test('FR-LIST-007: "Pick one for me" stops at a book and starts it; at once with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page);
  await want(page, { title: 'Momo' });
  await want(page, { title: 'Kitchen' });
  await page.goto('/add');
  await page.getByRole('button', { name: 'Pick for me' }).click();
  const sheet = page.getByRole('dialog', { name: 'Your next book' });
  const title = (await sheet.locator('.picked b').textContent()) ?? '';
  expect(['Momo', 'Kitchen']).toContain(title);
  await sheet.getByRole('button', { name: 'Try another' }).click();
  await expect(sheet.locator('.picked b')).toBeVisible();
  const last = (await sheet.locator('.picked b').textContent()) ?? '';
  await sheet.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(last);
});
