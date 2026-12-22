import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-STATS-001, FR-STATS-002, FR-STATS-004, FR-STATS-010, FR-STATS-011: the group\'s widgets below its members', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(page, await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE', pages: 1000 }));
  await finishBook(page, await startBook(page, { title: 'Kitchen', ring: 'asia', country: 'JP', pages: 234 }));
  await startBook(ben, { title: 'Americanah', ring: 'africa', country: 'NG' });

  await page.goto('/group');
  const reading = page.getByRole('region', { name: 'Reading now' });
  await expect(reading).toBeAttached();
  // Below the members, which stay where they are.
  const members = await page.getByRole('button', { name: /Ben/ }).first().boundingBox();
  const widget = await reading.boundingBox();
  expect(widget?.y ?? 0).toBeGreaterThan((members?.y ?? 0) + (members?.height ?? 0));

  // FR-STATS-011: the hint scrolls there and goes.
  const hint = page.getByRole('button', { name: '1,234 pages and more' });
  await hint.tap();
  await expect(reading).toBeInViewport({ ratio: 0.9 });
  await expect(hint).toBeHidden();

  await expect(page.getByRole('region', { name: 'pages read' })).toContainText('from 2 books');
  await expect(page.getByRole('region', { name: 'pages read' }).getByRole('img', { name: '1,234' })).toBeAttached();
  const kilometres = page.getByRole('region', { name: 'km travelled' });
  await kilometres.scrollIntoViewIfNeeded();
  await expect(kilometres).toContainText(/% of the way around the Earth/);
  // The count ends at the total that screen readers hear from the start.
  const total = (await kilometres.locator('.widget-number .visually-hidden').textContent()) ?? '';
  expect(Number(total.replace(/\D/g, ''))).toBeGreaterThan(8000);
  await expect(kilometres.locator('.widget-number [aria-hidden]')).toHaveText(total);

  // FR-STATS-010: the pin opens the map at that book, the cover its page.
  await reading.getByRole('button', { name: 'Show “Americanah” on the map' }).tap();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('region', { name: /Nigeria/ })).toBeVisible();
  await page.goto('/group');
  await reading.getByRole('button', { name: 'Americanah, read by Ben' }).tap();
  await expect(page).toHaveURL(/\/group\/book\//);
});

test('FR-STATS-006: with reduced motion the numbers stand at their end at once; an empty group says so', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  await page.goto('/group');
  await expect(page.getByRole('region', { name: 'Reading now' })).toContainText('Nobody is reading a book right now');
  await expect(page.getByRole('region', { name: 'pages read' })).toContainText('Finish a book to start counting.');
  await finishBook(page, await startBook(page, { title: 'A', ring: 'europe', country: 'DE' }));
  await finishBook(page, await startBook(page, { title: 'B', ring: 'europe', country: 'FR' }));
  await page.reload();
  const kilometres = page.getByRole('region', { name: 'km travelled' });
  await kilometres.scrollIntoViewIfNeeded();
  const total = (await kilometres.locator('.widget-number .visually-hidden').textContent()) ?? '';
  await expect(kilometres.locator('.widget-number [aria-hidden]')).toHaveText(total, { timeout: 1000 });
});

test('FR-STATS-003, FR-STATS-009: a member\'s journey on the schematic map, and the regions still unread', async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  for (const [title, ring, country] of [['Der Schwarm', 'europe', 'DE'], ['Kitchen', 'asia', 'JP'], ['Faust', 'europe', 'DE'], ['Pedro Páramo', 'americas', 'MX']] as const) await finishBook(page, await startBook(page, { title, ring, country }));
  await finishBook(ben, await startBook(ben, { title: 'Americanah', ring: 'africa', country: 'NG' }));

  await page.goto('/group');
  const journey = page.getByRole('region', { name: 'Journey' });
  await journey.scrollIntoViewIfNeeded();
  // FR-STATS-011: past the first widget, also after a jump, the hint is gone.
  await expect(page.locator('.scroll-hint')).toBeHidden();
  // Starts with the viewer: three places, the two German books share a pin with a count.
  await expect(journey.getByRole('combobox', { name: 'Whose journey' }).locator('option:checked')).toHaveText('Ada');
  await expect(journey.locator('.journey-pin')).toHaveCount(3);
  await expect(journey.locator('.journey-pin text')).toHaveText('2');
  await expect(journey.getByRole('listitem')).toHaveText([/^Der Schwarm, Germany/, /^Kitchen, Japan/, /^Faust, Germany/, /^Pedro Páramo, Mexico/]);
  await expect(journey.locator('.journey-route')).toHaveAttribute('d', /^M/);
  await expect(journey).toContainText('Stop 4 of 4 · Mexico');
  // A tap on a pin names its books in turn; the arrows go from stop to stop.
  const german = journey.locator('.journey-pin', { has: page.locator('text') });
  await german.locator('text').click();
  await expect(journey).toContainText('Stop 1 of 4 · Germany');
  await german.locator('text').click();
  await expect(journey).toContainText('Stop 3 of 4 · Germany');
  await journey.getByRole('button', { name: 'Previous stop' }).tap();
  await expect(journey).toContainText('Stop 2 of 4 · Japan');
  await journey.getByRole('combobox', { name: 'Whose journey' }).selectOption({ label: 'Ben' });
  await expect(journey.locator('.journey-pin')).toHaveCount(1);
  await expect(journey).toContainText('Stop 1 of 1 · Nigeria');

  // Everyone's books as one journey, in the order they were finished.
  await journey.getByRole('combobox', { name: 'Whose journey' }).selectOption({ label: 'Whole group' });
  await expect(journey.locator('.journey-pin')).toHaveCount(4);
  await expect(journey).toContainText('Ben · Stop 5 of 5 · Nigeria');

  // FR-STATS-009: Western Europe, East Asia, Central America and West Africa are read.
  await page.getByRole('region', { name: 'Unexplored' }).getByRole('button').tap();
  const sheet = page.getByRole('dialog', { name: 'Unexplored' });
  await expect(sheet.getByRole('listitem')).toHaveCount(16);
  await expect(sheet.getByRole('heading', { name: /Oceania/ })).toContainText('nothing read yet');
  await expect(sheet.getByText('East Asia', { exact: true })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).tap();

  await journey.getByRole('button', { name: /Americanah/ }).tap();
  await expect(page).toHaveURL(/\/group\/book\//);
});
