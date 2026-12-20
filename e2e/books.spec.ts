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
  await expect(page.getByRole('main').getByText('Reading now')).toBeVisible();
  await expect(page.getByText('Asia', { exact: true })).toBeVisible();
});

test('FR-BOOK-002, FR-BOOK-005: search prefills the book; two books are read at once', async ({ page }) => {
  await signUp(page);
  await page.route('**/api/books/search?**', (route) =>
    route.fulfill({ json: { failed: false, results: [{ title: 'Der Schwarm', author: 'Frank Schätzing', coverUrl: null, year: 2004 }] } }),
  );
  await page.goto('/add');
  await page.getByLabel('Search title or author').fill('Schwarm');
  await page.getByRole('button', { name: /^Der Schwarm/ }).click();
  await expect(page.getByText('Frank Schätzing')).toBeVisible();
  await page.getByRole('radio', { name: 'Europe' }).click();
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByText('“Der Schwarm” is on your list now.', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Half of a Yellow Sun');
  await page.getByRole('radio', { name: 'Africa' }).click();
  await page.getByRole('button', { name: 'Start reading' }).click();
  // Both are listed under "Reading now" (the made-up covers carry the titles too); the status
  // bar, outside the screen, shows one of them as well.
  await expect(page.getByRole('main').locator('b', { hasText: 'Der Schwarm' })).toBeVisible();
  await expect(page.getByRole('main').locator('b', { hasText: 'Half of a Yellow Sun' })).toBeVisible();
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

test('FR-BOOK-002, NFR-UX-003: result shapes while searching; earlier results stay until new ones arrive', async ({ page }) => {
  await signUp(page);
  // Each of these searches is held back until released; `asked` resolves once it has been sent.
  const held = new Map<string, { asked: Promise<void>; arrived: () => void; release: () => void; gate: Promise<void> }>();
  for (const q of ['Schwarm', 'Schwarm 2']) {
    let arrived = () => {};
    let release = () => {};
    const asked = new Promise<void>((resolve) => (arrived = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    held.set(q, { asked, arrived, release, gate });
  }
  const answer = async (q: string) => {
    const entry = held.get(q);
    await entry?.asked;
    entry?.release();
  };
  await page.route('**/api/books/search?**', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    const entry = held.get(q);
    if (entry) {
      entry.arrived();
      await entry.gate;
    }
    await route.fulfill({ json: { failed: false, results: [{ title: `Result for ${q}`, author: null, coverUrl: null, year: null }] } });
  });
  await page.goto('/add');
  const field = page.getByLabel('Search title or author');
  await field.fill('Schwarm');
  // The first search: grey rows in the shape of results.
  await expect(page.getByRole('status', { name: 'Loading…' })).toBeVisible();
  await expect(page.locator('.skeleton .bone-cover')).toHaveCount(3);
  await answer('Schwarm');
  await expect(page.getByRole('button', { name: /^Result for Schwarm/ })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading…' })).toHaveCount(0);
  // A newer search: the earlier results stay, faded and marked busy, until new ones arrive.
  await field.fill('Schwarm 2');
  await expect(page.locator('.results[aria-busy="true"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Result for Schwarm/ })).toBeVisible();
  await answer('Schwarm 2');
  await expect(page.getByRole('button', { name: /^Result for Schwarm 2/ })).toBeVisible();
  await expect(page.locator('.results[aria-busy="true"]')).toHaveCount(0);
  // Back to the first words: answered from memory, without asking again.
  let askedAgain = false;
  page.on('request', (request) => (askedAgain ||= request.url().includes('/api/books/search')));
  await field.fill('schwarm ');
  await expect(page.getByRole('button', { name: 'Result for Schwarm', exact: true })).toBeVisible();
  expect(askedAgain).toBe(false);
});

test('FR-MAP-005: a tapped country is chosen even when the field loses focus first, as on the iPhone', async ({ page }) => {
  await signUp(page);
  await page.goto('/add');
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Hundert Jahre Einsamkeit');
  const where = page.getByRole('combobox', { name: 'Pin on the map (optional)' });
  await where.tap();
  await where.fill('colom');
  const colombia = page.getByRole('option', { name: /Colombia/ });
  await expect(colombia).toBeVisible();
  // iOS Safari: the field's blur comes before the tap reaches the list.
  await where.evaluate((field) => (field as HTMLInputElement).blur());
  await colombia.tap();
  await expect(where).toHaveValue('Colombia');
  await expect(page.getByRole('radio', { name: 'Americas' })).toBeChecked();
  // A tap elsewhere closes the list without changing the choice.
  await where.tap();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByText('Which ring is it for?').tap();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(where).toHaveValue('Colombia');
});
