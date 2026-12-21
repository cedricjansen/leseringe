import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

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
  await page.getByLabel('Search title, author, ISBN or DOI').fill('Schwarm');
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

test('FR-BOOK-002, FR-BOOK-012: when the search is down: "Try again", and the own entry prefilled', async ({ page }) => {
  await signUp(page);
  await page.goto('/add');
  // Book search is switched off for the browser tests: the server answers "failed".
  let asked = 0;
  page.on('request', (request) => (asked += request.url().includes('/api/books/search') ? 1 : 0));
  await page.getByLabel('Search title, author, ISBN or DOI').fill('Anything');
  await expect(page.getByRole('alert').filter({ hasText: 'The book search isn’t reachable right now.' })).toBeVisible();
  // "Try again" asks once more.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => asked).toBe(2);
  // NFR-UI-007: the ways on are Liquid Glass capsules.
  const own = page.getByRole('button', { name: 'Add “Anything” yourself' });
  await expect(own).toHaveCSS('border-radius', '22px');
  await own.click();
  // What was typed becomes the title.
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Anything');
});

test('FR-BOOK-009, FR-BOOK-010, FR-BOOK-014: glass search field, ISBN and DOI recognised, books on the list marked, group suggestions', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Der Schwarm', author: 'Frank Schätzing', ring: 'europe' }), { rating: 5 });
  await startBook(page, { title: 'Americanah', author: 'Chimamanda Ngozi Adichie', ring: 'africa' });
  const searched: string[] = [];
  await page.route('**/api/books/search?**', (route) => {
    searched.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    return route.fulfill({
      json: {
        failed: false,
        results: [
          { title: 'Americanah', author: 'Chimamanda Ngozi Adichie', coverUrl: null, year: 2013, isbn: '9780307271082' },
          { title: 'Half of a Yellow Sun', author: 'Chimamanda Ngozi Adichie', coverUrl: null, year: 2006, isbn: null },
        ],
      },
    });
  });
  await page.goto('/add');

  // Before typing: what the groups read, and the search field as a glass capsule.
  const field = page.getByLabel('Search title, author, ISBN or DOI');
  await expect(page.getByRole('search')).toHaveCSS('border-radius', '25px');
  expect(await page.getByRole('search').evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  await expect(field).toHaveAttribute('placeholder', 'Title, author, ISBN or DOI');
  await expect(page.getByRole('region', { name: 'Read in your groups' }).getByRole('button', { name: 'Der Schwarm' })).toBeVisible();

  // While typing: results with author and year, a count, and a mark for books already on the list.
  await field.fill('Adichie');
  await expect(page.getByText('2 results')).toBeVisible();
  const rows = page.locator('.result-row');
  await expect(rows.nth(0)).toContainText('Chimamanda Ngozi Adichie · 2013');
  await expect(rows.nth(0)).toContainText('On your list');
  await expect(rows.nth(1)).not.toContainText('On your list');
  await expect(page.getByRole('region', { name: 'Read in your groups' })).toHaveCount(0);

  // FR-BOOK-010: an ISBN with hyphens is recognised and looked up; a wrong check digit is named and asks nothing.
  await field.fill('978-0-307-27108-2');
  await expect(page.getByText('ISBN recognised')).toBeVisible();
  await expect.poll(() => searched.at(-1)).toBe('978-0-307-27108-2');
  const before = searched.length;
  await field.fill('978-0-307-27108-3');
  await expect(page.getByRole('alert').filter({ hasText: 'check digit' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(searched.length).toBe(before);
  await field.fill('https://doi.org/10.1000/xyz123');
  await expect(page.getByText('DOI recognised · looked up at Crossref')).toBeVisible();

  // The clear button empties the field and keeps the keyboard there.
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();

  // A suggestion starts that book.
  await page.getByRole('region', { name: 'Read in your groups' }).getByRole('button', { name: 'Der Schwarm' }).click();
  await expect(page.getByText('Frank Schätzing')).toBeVisible();
  await ben.context().close();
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
  const field = page.getByLabel('Search title, author, ISBN or DOI');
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
