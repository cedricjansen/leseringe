import { devices, expect, test, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

const LONG = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen und andere außergewöhnlich lange Geschichten aus einer Zeit, in der Titel noch eine ganze Seite füllten';

/** How far a screen can be pushed sideways. */
const sideways = (page: Page) => page.locator('#main').evaluate((main) => main.scrollWidth - main.clientWidth);

test('NFR-UI-017, FR-PROF-003, FR-BOOK-012, FR-STATS-003: long names and titles stay inside their places on a small screen', async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signUp(page, 'Maximiliane-Alexandra von Hohenstein');
  const link = await groupLink(page, 'Readers');
  await finishBook(page, await startBook(page, { title: 'Pachinko', ring: 'asia' }));
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: LONG, ring: 'europe' }), { review: 'Lang' });
  await context.close();

  // Another reader's shelf: the title ends with its cover's column.
  await page.goto('/group');
  await page.getByRole('main').getByRole('button', { name: /Ben/ }).first().click();
  await expect(page.locator('.cover-cell .cover-title')).toBeVisible();
  expect(await sideways(page)).toBe(0);

  // The journey's title stays on one line beside a long name.
  await page.goto('/group');
  const title = page.locator('.journey-head .widget-title');
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(30);

  // Nothing found for a long title: the button grows with its words.
  await page.goto('/add');
  await page.getByLabel('Search title, author, ISBN or DOI').fill(LONG);
  const own = page.locator('.search-actions button').last();
  await expect(own).toContainText('…');
  expect(await own.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  expect(await sideways(page)).toBe(0);
});
