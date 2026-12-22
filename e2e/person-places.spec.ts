import { devices, expect, test, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

const place = (page: Page) => page.locator('#main').evaluate((main) => Math.round(main.scrollTop));
const scrollTo = async (page: Page, top: number) => {
  await page.locator('#main').evaluate((main, to) => main.scrollTo(0, to), top);
  return place(page);
};
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Ada and Ben share a group; both have enough books for long screens. */
async function readers(page: Page, ben: Page) {
  await signUp(page, 'Ada');
  await signUp(ben, 'Ben', await groupLink(page, 'Readers'));
  for (let i = 1; i <= 7; i++) {
    await finishBook(ben, await startBook(ben, { title: `Ben ${String(i)}`, ring: 'asia' }), { rating: 4 });
    await finishBook(page, await startBook(page, { title: `Ada ${String(i)}`, ring: 'europe' }));
  }
}

test('FR-PROF-007, FR-PAGE-001: every screen on the way back is as it was left', async ({ page, browser }) => {
  const context = await browser.newContext(devices['iPhone 15']);
  await readers(page, await context.newPage());
  await context.close();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

  // Activity, scrolled down -> Ben -> scrolled down -> a book -> Ben again, from its readers.
  await page.goto('/activity');
  await expect(page.getByRole('article').first()).toBeVisible();
  const activity = await scrollTo(page, 700);
  expect(activity).toBeGreaterThan(300);
  await page.locator('.ev .who').getByRole('button', { name: 'Open Ben’s profile' }).nth(2).evaluate((button: HTMLElement) => button.click());
  await expect(page.locator('.cover-item').first()).toBeVisible();
  const profile = await scrollTo(page, 250);
  expect(profile).toBeGreaterThan(100);
  await page.locator('.cover-item', { hasText: 'Ben 3' }).evaluate((button: HTMLElement) => button.click());
  await expect(title(page, 'Ben 3')).toBeVisible();
  await expect.poll(() => place(page)).toBe(0);
  await page.locator('.readers').getByRole('button', { name: /^Ben/ }).click();
  await expect(title(page, 'Ben')).toBeVisible();

  // All the way back, each named after where it leads.
  await page.getByRole('button', { name: 'Back to Ben 3' }).click();
  await expect(title(page, 'Ben 3')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Ben', exact: true }).click();
  await expect(title(page, 'Ben')).toBeVisible();
  await expect.poll(() => place(page)).toBe(profile);
  await page.getByRole('button', { name: 'Back to Activity' }).click();
  await expect(title(page, 'Activity')).toBeVisible();
  await expect.poll(() => place(page)).toBe(activity);
  // And forward again, as with the iPhone's swipe.
  await page.goForward();
  await expect(title(page, 'Ben')).toBeVisible();
  await page.goBack();
  await expect.poll(() => place(page)).toBe(activity);

  // One's own photo far down Activity: the Me tab starts at its top.
  await scrollTo(page, 700);
  await page.getByRole('button', { name: 'Open your profile' }).nth(2).evaluate((button: HTMLElement) => button.click());
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.locator('.cover-item, .row').first()).toBeVisible();
  await expect.poll(() => place(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('FR-PROF-007: the Group tab, the map and a reload', async ({ page, browser }) => {
  const context = await browser.newContext(devices['iPhone 15']);
  await readers(page, await context.newPage());
  await context.close();

  // The member list: Back leads to the group, on the same place.
  await page.goto('/group');
  const row = page.getByRole('button', { name: /Ben/ }).filter({ has: page.locator('.avatar') }).first();
  await row.scrollIntoViewIfNeeded();
  const group = await place(page);
  await row.click();
  await expect(title(page, 'Ben')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Readers' }).click();
  await expect(title(page, 'Group')).toBeVisible();
  await expect.poll(() => place(page)).toBe(group);

  // Opened at one of Ben's pins, and reloaded on a profile over the map: Back shows a map that fills the screen.
  const other = (await (await page.request.get('/api/books/map')).json()) as { pins: { user: { displayName: string }; book: { id: string } }[] };
  await page.goto(`/map?pin=${other.pins.find((pin) => pin.user.displayName === 'Ben')?.book.id ?? ''}`);
  await page.locator('.map-card').getByRole('button', { name: 'Open Ben’s profile' }).first().click();
  await expect(title(page, 'Ben')).toBeVisible();
  await page.reload();
  await expect(title(page, 'Ben')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Map' }).click();
  const canvas = page.locator('.map-screen canvas').first();
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await canvas.boundingBox())?.height ?? 0).toBeGreaterThan(500);

  // No button within a button, on any of the screens.
  for (const tab of ['activity', 'map', 'group', 'me']) {
    await page.goto(`/${tab}`);
    await page.waitForTimeout(500);
    expect(await page.locator('button button, button a, label button').count()).toBe(0);
  }
});
