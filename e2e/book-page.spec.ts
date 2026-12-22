import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, openSettings, signUp, startBook } from './helpers.ts';

test('FR-PAGE-001, FR-PAGE-003, FR-PAGE-004, FR-PAGE-007: a book\'s page from Activity: the group\'s stars and reviews, one page per book', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia', country: 'KR' }), { rating: 5, review: 'Wonderful' });

  await page.goto('/activity');
  // The newest entry: Ben finished it.
  await page.getByRole('main').getByRole('button', { name: 'Pachinko', exact: true }).first().click();
  await expect(page).toHaveURL(/\/activity\/book\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();
  const head = page.getByRole('region', { name: 'Pachinko' });
  await expect(head.getByText('Min Jin Lee')).toBeVisible();
  await expect(head.getByText('5.0')).toBeVisible();
  await expect(head.getByText('1 rating')).toBeVisible();
  const readers = page.locator('.list.readers');
  await expect(readers.getByRole('button', { name: /Ben/ })).toContainText('Finished · Asia · 🇰🇷 South Korea');
  await expect(readers.getByText('“Wonderful”')).toBeVisible();
  await expect(readers.getByRole('img', { name: '5 stars' })).toBeVisible();

  // FR-PAGE-005: the shops, by title and author (no ISBN known here), opening outside the app.
  const shops = page.locator('.list.shops a');
  await expect(shops).toHaveText(['Amazon', 'Thalia', 'Hugendubel', 'genialokal.de', 'Google Books']);
  await expect(shops.first()).toHaveAttribute('href', 'https://www.amazon.com/s?k=Pachinko%20Min%20Jin%20Lee&i=stripbooks');
  for (const shop of await shops.all()) {
    await expect(shop).toHaveAttribute('target', '_blank');
    await expect(shop).toHaveAttribute('rel', 'noopener noreferrer');
  }

  // FR-PAGE-004: a reader opens their profile; back leads to the book.
  await readers.getByRole('button', { name: /Ben/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ben' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Pachinko' }).click();

  await expect(page).toHaveURL(/\/activity\/book\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();

  // The address can be shared: it opens the same page, and Back leads to the tab.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();

  // FR-PAGE-006 was withdrawn: the page offers no "Read this too".
  await expect(page.getByRole('button', { name: 'Read this too' })).toHaveCount(0);
  await startBook(page, { title: 'pachinko', author: 'Min-Jin Lee', ring: 'asia' });

  // FR-PAGE-007: one page for both entries; one's own now shows there too.
  await page.goto('/activity');
  await page.getByRole('main').getByRole('button', { name: 'Pachinko', exact: true }).first().click();
  await expect(page.getByText('You’re reading this')).toBeVisible();
  await expect(page.locator('.list.readers .row')).toHaveCount(2);
  await expect(page.locator('.list.readers')).toContainText('Ada (you)');
  await page.getByRole('button', { name: 'Back to Activity' }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await ben.context().close();
});

test('FR-PAGE-001: other people\'s covers, the map\'s list and search results open the page', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Momo', author: 'Michael Ende', ring: 'europe', country: 'DE' }), { rating: 4 });

  // A profile's cover.
  await page.goto('/group');
  await page.getByRole('main').getByRole('button', { name: /^Ben/ }).click();
  await page.locator('.cover-item', { hasText: 'Momo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Momo' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Ben' }).click();
  // Back to the profile it was opened from.
  await expect(page.getByRole('heading', { level: 1, name: 'Ben' })).toBeVisible();

  // A search result, before the book is started.
  await page.route('**/api/books/search?**', (route) =>
    route.fulfill({ json: { failed: false, results: [{ title: 'Momo', author: 'Michael Ende', coverUrl: null, year: 1973, isbn: '9783522202107' }] } }),
  );
  await page.goto('/add');
  await page.getByLabel('Search title, author, ISBN or DOI').fill('Momo');
  await page.getByRole('button', { name: 'Book page: Momo' }).click();
  await expect(page).toHaveURL(/\/add\/book\?title=Momo/);
  await expect(page.locator('.list.readers')).toContainText('Ben');
  await page.getByRole('button', { name: 'Back to Add' }).click();
  // The search is still there.
  await expect(page.getByLabel('Search title, author, ISBN or DOI')).toHaveValue('Momo');
  await ben.context().close();
});

test('NFR-UI-015: Light · Auto · Dark in Settings, kept on the device', async ({ page }) => {
  await signUp(page);
  await openSettings(page);
  const appearance = page.getByRole('radiogroup', { name: 'Appearance' });
  // Symbols only: sun, half circle, moon; their names are for screen readers.
  await expect(appearance.getByRole('radio')).toHaveText(['', '', '']);
  await expect(appearance.getByRole('radio').nth(0)).toHaveAccessibleName('Light');
  await expect(appearance.getByRole('radio').nth(1)).toHaveAccessibleName('Auto');
  await expect(appearance.getByRole('radio').nth(2)).toHaveAccessibleName('Dark');
  await expect(appearance.getByRole('radio', { name: 'Auto' })).toHaveAttribute('aria-checked', 'true');

  await appearance.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.reload();
  // Applied before the app starts: no flash of light colours.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await openSettings(page);
  await page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 247)');
  await page.getByRole('radiogroup', { name: 'Appearance' }).getByRole('radio', { name: 'Auto' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
});

test('FR-PAGE-002, NFR-UX-003: the details show skeleton shapes while loading, then show and stay', async ({ page }) => {
  await signUp(page);
  const book = await startBook(page, { title: 'Momo', author: 'Michael Ende', ring: 'europe' });
  let asked = 0;
  await page.route('**/api/books/*/details', async (route) => {
    asked++;
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ json: { details: { publisher: 'Thienemann', pages: 304, description: ['A girl who listens.'] } } });
  });
  await page.goto(`/activity/book/${book}`);
  await expect(page.locator('.details-loading .bone').first()).toBeVisible();
  await expect(page.locator('.details-loading')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText('A girl who listens.')).toBeVisible();
  // They stay, and are asked for once, however often the app redraws (scrolling, the status row).
  await page.locator('#main').evaluate((m) => m.scrollTo(0, m.scrollHeight));
  await page.waitForTimeout(2000);
  await expect(page.getByText('A girl who listens.')).toBeVisible();
  await expect(page.getByText('Thienemann')).toBeVisible();
  expect(asked).toBe(1);
});
