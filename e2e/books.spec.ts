import { expect, test } from '@playwright/test';
import { signUp } from './helpers.ts';

test('FR-BOOK-003, FR-RING-001, FR-MAP-005: a book of one\'s own, with ring and country', async ({ page }) => {
  await signUp(page);
  await page.goto('/add');
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Kafka am Strand');
  await expect(page.getByRole('button', { name: 'Start reading' })).toBeDisabled();
  await page.getByRole('radio', { name: 'Asia' }).click();
  // Only Asia's countries are offered, and typing filters them.
  const where = page.getByRole('combobox', { name: 'Pin on the map (optional)' });
  await where.fill('ja');
  await expect(page.getByRole('option', { name: /Germany/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Japan/ }).click();
  await expect(where).toHaveValue('Japan');
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByText('“Kafka am Strand” is on your list now.', { exact: false })).toBeVisible();
  await expect(page.getByText('Reading now')).toBeVisible();
  await expect(page.getByText('Asia', { exact: true })).toBeVisible();
});

test('FR-BOOK-002, FR-BOOK-005: search prefills the book; two books are read at once', async ({ page }) => {
  await signUp(page);
  await page.route('**/api/books/search?**', (route) =>
    route.fulfill({ json: { failed: false, results: [{ title: 'Der Schwarm', author: 'Frank Schätzing', coverUrl: null, year: 2004 }] } }),
  );
  await page.goto('/add');
  await page.getByLabel('Search title or author').fill('Schwarm');
  await page.getByRole('button', { name: /Der Schwarm/ }).click();
  await expect(page.getByText('Frank Schätzing')).toBeVisible();
  await page.getByRole('radio', { name: 'Europe' }).click();
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByText('“Der Schwarm” is on your list now.', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Half of a Yellow Sun');
  await page.getByRole('radio', { name: 'Africa' }).click();
  await page.getByRole('button', { name: 'Start reading' }).click();
  // Both are listed under "Reading now" (the made-up covers carry the titles too).
  await expect(page.locator('b', { hasText: 'Der Schwarm' })).toBeVisible();
  await expect(page.locator('b', { hasText: 'Half of a Yellow Sun' })).toBeVisible();
});

test('FR-BOOK-002: when the search is down, the own entry still works', async ({ page }) => {
  await signUp(page);
  await page.goto('/add');
  // Book search is switched off for the browser tests: the server answers "failed".
  await page.getByLabel('Search title or author').fill('Anything');
  await expect(page.getByText('The book search is not available right now. Add the book yourself.')).toBeVisible();
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  // What was typed becomes the title.
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Anything');
});

test('FR-MAP-005: countries grouped by ring; choosing one also chooses its ring', async ({ page }) => {
  await signUp(page);
  await page.goto('/add');
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Die Blechtrommel');
  const where = page.getByRole('combobox', { name: 'Pin on the map (optional)' });
  await where.click();
  for (const ring of ['Europe', 'Asia', 'Africa', 'Oceania', 'Americas']) await expect(page.getByRole('group', { name: ring })).toBeVisible();
  await where.fill('germ');
  await expect(page.getByRole('option')).toHaveText(['No country', /Germany/]);
  await where.press('ArrowDown');
  await where.press('Enter');
  await expect(where).toHaveValue('Germany');
  await expect(page.getByRole('radio', { name: 'Europe' })).toBeChecked();
  // Another ring: the country does not belong to it, so it is cleared.
  await page.getByRole('radio', { name: 'Asia' }).click();
  await expect(where).toHaveValue('');
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByText('is on your list now', { exact: false })).toBeVisible();
});
