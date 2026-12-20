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

test('NFR-UI-005: the tab bar floats as a bubble of its own, with "Reading now" as a bubble above it', async ({ page }) => {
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

  // "Reading now" is a separate bubble above the bar, not touching it.
  const status = await box(page, '.status-bar');
  expect(status.y + status.height).toBeLessThan(tabbar.y);
  expect(status.x).toBeGreaterThan(tabbar.x);
});

test('NFR-UI-005: scrolling down tucks the bar in, scrolling up brings it back', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Momo', ring: 'europe' });
  await page.goto('/me');
  await expect(page.locator('.status-bar')).toBeVisible();
  // Enough to scroll, whatever this screen holds.
  await page.locator('#main').evaluate((main) => {
    const room = document.createElement('div');
    room.style.height = '2000px';
    main.append(room);
  });
  const full = await box(page, '.tabbar');

  await page.locator('#main').evaluate((main) => main.scrollTo(0, 600));
  await expect(page.locator('.app')).toHaveClass(/collapsed/);
  await expect(page.locator('.status-bar')).toBeHidden();
  await expect.poll(async () => (await box(page, '.tabbar')).height).toBeLessThan(full.height);
  await tabsHittable(page);
  // The labels hide, but every tab keeps its name.
  await expect(page.getByRole('button', { name: 'Activity' })).toBeVisible();

  await page.locator('#main').evaluate((main) => main.scrollTo(0, 300));
  await expect(page.locator('.app')).not.toHaveClass(/collapsed/);
  await expect(page.locator('.status-bar')).toBeVisible();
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
