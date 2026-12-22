import { expect, test, type Locator, type Page } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

const blur = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).backdropFilter);
async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not on screen');
  return box;
}
const scrollMain = (page: Page, to: 'end' | 'start') =>
  page.locator('#main').evaluate((main, where) => main.scrollTo(0, where === 'end' ? main.scrollHeight : 0), to);

test('NFR-UI-007: the navigation layer shares one glass material; content does not', async ({ page }) => {
  await signUp(page);
  await page.goto('/me');
  await expect(blur(page.getByRole('navigation'))).resolves.toContain('blur');
  await expect(blur(page.locator('.card').first())).resolves.toBe('none');
  await expect(blur(page.locator('.list').first())).resolves.toBe('none');

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Password' }).click();
  await expect(blur(page.getByRole('button', { name: 'Back to Settings' }))).resolves.toContain('blur');
  await page.getByRole('button', { name: 'Back to Settings' }).click();

  const book = await startBook(page, { title: 'Glass Sheet Book', ring: 'asia' });
  await finishBook(page, book);
  await page.goto('/me');
  await page.getByRole('main').getByRole('button', { name: /Glass Sheet Book/ }).click();
  await page.getByRole('button', { name: 'Delete book' }).click();
  await expect(blur(page.getByRole('alertdialog'))).resolves.toContain('blur');
});

test('NFR-UI-007: with more contrast the glass turns solid', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await signUp(page);
  await page.goto('/me');
  await expect(blur(page.getByRole('navigation'))).resolves.toBe('none');
});

test('NFR-UI-008: screens below the tabs have a floating bar with back button and title that stays while scrolling', async ({ page }) => {
  await signUp(page);
  const book = await startBook(page, { title: 'Bar Test Book', ring: 'europe' });
  await finishBook(page, book);
  await page.goto('/me');
  await page.getByRole('main').getByRole('button', { name: /Bar Test Book/ }).click();

  const bar = page.locator('header.navbar');
  await expect(bar.getByRole('heading', { name: 'Edit book' })).toBeVisible();
  // The tab's own title steps back, so the page has one title.
  await expect(page.getByRole('heading', { name: 'Me', exact: true })).toHaveCount(0);
  const back = bar.getByRole('button', { name: 'Back to Me' });
  expect((await boxOf(back)).height).toBeGreaterThanOrEqual(44);
  // Edit book saves from the top, never from under another bar.
  const save = bar.getByRole('button', { name: 'Save' });
  await scrollMain(page, 'end');
  for (const control of [back, save]) {
    const box = await boxOf(control);
    expect(box.y).toBeLessThan(80);
    await expect(control).toBeInViewport();
  }
  await page.getByLabel('Title').fill('Bar Test Renamed');
  await save.click();
  await expect(page.getByRole('main').getByRole('button', { name: /Bar Test Renamed/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Me', exact: true })).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test('NFR-UI-009: content fades out under the bars, but not on the map', async ({ page }) => {
  await signUp(page);
  await page.goto('/me');
  const edge = (where: '::before' | '::after') =>
    page.locator('.app').evaluate((app, pseudo) => getComputedStyle(app, pseudo).backgroundImage, where);
  await expect(edge('::before')).resolves.toContain('gradient');
  await expect(edge('::after')).resolves.toContain('gradient');
  await page.goto('/map');
  await expect(page.locator('.map-screen')).toBeVisible();
  await expect(page.locator('.app').evaluate((app) => getComputedStyle(app, '::after').display)).resolves.toBe('none');
});

test('NFR-UI-013: a pressed control gives a little, but not with reduced motion', async ({ page }) => {
  await signUp(page);
  await page.goto('/me');
  const tab = page.getByRole('navigation').getByRole('button', { name: 'Map' });
  const scaleWhilePressed = async () => {
    const box = await boxOf(tab);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const scale = await tab.evaluate((el) => getComputedStyle(el).scale);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    return scale;
  };
  await expect.poll(scaleWhilePressed).toBe('0.96');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(scaleWhilePressed()).resolves.toBe('none');
});

test('NFR-UI-017: buttons are capsules, fields share their corners, and "Cancel" closes what is not kept', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Kitchen', author: 'Banana Yoshimoto', ring: 'asia' });
  await page.goto('/me');
  await page.getByRole('button', { name: /^Reading now: Kitchen/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Mark as finished' });
  await expect(sheet.locator('.primary')).toHaveCSS('border-radius', '26px');
  await expect(sheet.locator('.field')).toHaveCSS('border-radius', '14px');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
  // For later: the title and the button name the same thing.
  await page.goto('/add');
  await page.getByRole('button', { name: 'Book not found? Add your own' }).click();
  await page.getByRole('button', { name: 'For later', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Save for later' })).toBeVisible();
  await expect(page.locator('.add-details .primary')).toHaveText('Save for later');
  await expect(page.locator('.add-details .primary')).toHaveCSS('border-radius', '26px');
});
