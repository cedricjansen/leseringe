import { devices, expect, test, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

const HEADERS = { origin: 'http://localhost:4317' };
const profile = (page: Page) => page.getByRole('heading', { level: 1, name: 'Ben' });
const place = (page: Page) => page.locator('#main').evaluate((main) => Math.round(main.scrollTop));
const photo = (page: Page) => page.getByRole('button', { name: 'Open Ben’s profile' });

test('FR-PROF-007: a tap on a photo opens the profile from everywhere, and Back returns to the same place', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  const finished = await startBook(ben, { title: 'Pachinko', ring: 'asia', country: 'KR' });
  await finishBook(ben, finished, { rating: 4 });
  await startBook(ben, { title: 'Kitchen', ring: 'asia', country: 'JP' });
  const comment = await ben.request.post(`/api/books/${finished}/comments/finished`, { headers: HEADERS, data: { body: 'What a book' } });
  expect(comment.status()).toBe(201);
  // One entry of one's own.
  await startBook(page, { title: 'Momo', ring: 'europe', country: 'DE' });

  // Activity: an entry further down; Back returns to it, also the browser's (the iPhone's swipe).
  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  await entry.scrollIntoViewIfNeeded();
  const before = await place(page);
  await photo(page).locator('visible=true').last().click();
  await expect(profile(page)).toBeVisible();
  await expect(page).toHaveURL(/\/activity\/person\/[0-9a-f-]{36}$/);
  expect(await place(page)).toBe(0);
  await page.goBack();
  await expect(entry).toBeVisible();
  expect(Math.abs((await place(page)) - before)).toBeLessThan(60);

  // A comment's author.
  await entry.getByRole('button', { name: /^Comments: 1/ }).click();
  await entry.locator('.comment').getByRole('button', { name: 'Open Ben’s profile' }).click();
  await expect(profile(page)).toBeVisible();
  // It survives a reload.
  await page.reload();
  await expect(profile(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Activity' }).click();
  await expect(entry).toBeVisible();

  // From a book's page, which waits beneath; from the profile on to a book, and all the way back.
  await entry.getByRole('button', { name: 'Pachinko', exact: true }).click();
  await page.locator('.readers').getByRole('button', { name: /^Ben/ }).click();
  await expect(profile(page)).toBeVisible();
  await page.locator('.cover-item', { hasText: 'Pachinko' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();
  await page.goBack();
  await expect(profile(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Pachinko' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Activity' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();

  // "Reading now" on the Group tab, with the name as part of the button.
  await page.goto('/group');
  await page.getByRole('region', { name: 'Reading now' }).getByRole('button', { name: 'Open Ben’s profile' }).click();
  await expect(profile(page)).toBeVisible();
  // The tab itself closes the profile.
  await page.getByRole('navigation').getByRole('button', { name: 'Group' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Group' })).toBeVisible();

  // The map: a pin opens its card, as before; the photo on the card opens the profile over the map.
  await page.goto(`/map?pin=${finished}`);
  await page.locator('.map-card').getByRole('button', { name: 'Open Ben’s profile' }).click();
  await expect(profile(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back to Map' }).click();
  await expect(page.locator('.map-card')).toBeVisible();

  // One's own photo opens the Me tab.
  await page.goto('/activity');
  await page.getByRole('button', { name: 'Open your profile' }).first().click();
  await expect(page).toHaveURL(/\/me$/);
  await context.close();
});

test('FR-PROF-007: the photo can be tapped on 44 points; an achievement\'s photo opens the profile too', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia', country: 'KR' }));
  await context.close();
  await page.goto('/activity');
  const button = page.locator('.milestone').getByRole('button', { name: 'Open Ben’s profile' });
  await button.scrollIntoViewIfNeeded();
  const area = await button.evaluate((el) => {
    const after = getComputedStyle(el, '::after');
    return [parseFloat(after.width), parseFloat(after.height)];
  });
  expect(Math.min(...area)).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(profile(page)).toBeVisible();
});
