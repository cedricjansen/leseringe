import { expect, test, type Page } from '@playwright/test';
import { signUp, startBook } from './helpers.ts';

const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} is not shown`);
  return b;
};

/** Every tab is at least 44 points high and wide enough to hit. */
async function tabsHittable(page: Page) {
  for (const button of await page.getByRole('navigation', { name: 'Screens' }).getByRole('button').all()) {
    const b = await button.boundingBox();
    expect(b?.height).toBeGreaterThanOrEqual(44);
    expect(b?.width).toBeGreaterThanOrEqual(44);
  }
}

test('NFR-UI-005, FR-STATUS-002: the tab bar floats; "Reading now" is attached to its top like a mini player', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Momo', ring: 'europe' });
  await page.goto('/activity');
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('no viewport');

  const tabbar = await box(page, '.tabbar');
  expect(tabbar.x).toBeGreaterThanOrEqual(10);
  expect(viewport.width - (tabbar.x + tabbar.width)).toBeGreaterThanOrEqual(10);
  expect(viewport.height - (tabbar.y + tabbar.height)).toBeGreaterThanOrEqual(10);
  expect(await page.locator('.tabbar').evaluate((nav) => getComputedStyle(nav).borderRadius)).toBe('33px');
  await tabsHittable(page);

  // The content scrolls behind a blurred bar.
  expect(await page.locator('.tabbar').evaluate((nav) => getComputedStyle(nav).backdropFilter)).toContain('blur');

  // Add is the filled round button; its name stays for screen readers.
  const add = page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Add', exact: true });
  expect(await add.locator('svg').evaluate((svg) => getComputedStyle(svg).borderRadius)).toBe('50%');

  // "Reading now" sits right on top of the bar, in the same glass, with a Finish pill.
  const status = await box(page, '.status-bar');
  expect(status.y + status.height).toBeLessThanOrEqual(tabbar.y);
  expect(tabbar.y - (status.y + status.height)).toBeLessThanOrEqual(10);
  expect(await page.locator('.status-bar').evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  await expect(page.locator('.status-bar .status-finish')).toHaveText('Finish');
});

/** Enough to scroll, whatever the screen holds. */
const makeRoom = (page: Page) =>
  page.locator('#main').evaluate((main) => {
    const room = document.createElement('div');
    room.style.height = '2000px';
    main.append(room);
  });

test('FR-STATUS-002: while a book is read, scrolling folds the bar to the current tab, with the row beside it', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Momo', ring: 'europe' });
  await page.goto('/me');
  await expect(page.locator('.status-bar')).toBeVisible();
  await makeRoom(page);

  await page.locator('#main').evaluate((main) => main.scrollTo(0, 600));
  await expect(page.locator('.app')).toHaveClass(/collapsed/);
  const me = page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Me' });
  await expect(page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Activity' })).toBeHidden();
  // One round tab left, the row on the same line beside it.
  await expect.poll(async () => (await box(page, '.tabbar')).width).toBeLessThan(80);
  const tab = await me.boundingBox();
  expect(tab?.width).toBeGreaterThanOrEqual(44);
  expect(tab?.height).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => Math.abs((await box(page, '.status-bar')).y - (await box(page, '.tabbar')).y)).toBeLessThan(4);
  expect((await box(page, '.status-bar')).x).toBeGreaterThan((await box(page, '.tabbar')).x + 50);

  // Tapping the one tab opens the bar again, on the same screen.
  await me.click();
  await expect(page.locator('.app')).not.toHaveClass(/collapsed/);
  await expect(page).toHaveURL(/\/me$/);
  await expect.poll(async () => (await box(page, '.tabbar')).width).toBeGreaterThan(300);
  await tabsHittable(page);
});

test('NFR-UI-005: with no book, scrolling down tucks the bar in, scrolling up brings it back', async ({ page }) => {
  await signUp(page);
  await page.goto('/me');
  await expect(page.getByRole('button', { name: 'Add, pick your next book' })).toBeVisible();
  await makeRoom(page);
  const full = await box(page, '.tabbar');

  await page.locator('#main').evaluate((main) => main.scrollTo(0, 600));
  await expect(page.locator('.app')).toHaveClass(/collapsed/);
  await expect.poll(async () => (await box(page, '.tabbar')).height).toBeLessThan(full.height);
  await tabsHittable(page);
  // The labels hide, but every tab keeps its name.
  await expect(page.getByRole('button', { name: 'Activity' })).toBeVisible();

  await page.locator('#main').evaluate((main) => main.scrollTo(0, 300));
  await expect(page.locator('.app')).not.toHaveClass(/collapsed/);
});

test('NFR-UI-006: sheets float with a gap to the edges; cards and lists are rounder', async ({ page }) => {
  await signUp(page);
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Sunday Readers');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now Sunday Readers' })).toBeVisible();
  expect(await page.locator('.list').first().evaluate((list) => getComputedStyle(list).borderRadius)).toBe('22px');

  await page.getByRole('button', { name: 'New group' }).click();
  const sheet = page.getByRole('dialog', { name: 'New group' });
  await expect(sheet).toBeVisible();
  await expect.poll(async () => (await sheet.boundingBox())?.y).toBeGreaterThan(0);
  const viewport = page.viewportSize();
  const b = await sheet.boundingBox();
  if (!viewport || !b) throw new Error('no sheet');
  expect(b.x).toBeGreaterThanOrEqual(8);
  expect(viewport.width - (b.x + b.width)).toBeGreaterThanOrEqual(8);
  await expect.poll(async () => viewport.height - ((await sheet.boundingBox())?.y ?? 0) - b.height).toBeGreaterThanOrEqual(8);
  expect(await sheet.evaluate((s) => getComputedStyle(s).borderRadius)).toBe('34px');
});
