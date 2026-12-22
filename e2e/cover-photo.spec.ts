import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { groupLink, signUp, startBook } from './helpers.ts';

/** A crooked book on a table: red above, blue below. Its corners, as parts of the photo. */
const CORNERS = [[0.25, 0.15], [0.8, 0.22], [0.75, 0.85], [0.18, 0.8]] as const;
const points = (list: readonly (readonly [number, number])[]) => list.map(([x, y]) => `${String(x * 900)},${String(y * 1200)}`).join(' ');
const photo = () =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#4a7a3a"/><polygon points="${points(CORNERS)}" fill="#d02020"/><polygon points="${points([[0.215, 0.475], [0.775, 0.535], CORNERS[2], CORNERS[3]])}" fill="#2040d0"/></svg>`,
    ),
  )
    .jpeg()
    .toBuffer();

/** Takes the photo, pulls the corners onto the book, and uses it. */
async function photograph(page: Page, badge: Locator) {
  await badge.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Choose from photos').setInputFiles({ name: 'book.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await expect(page.getByRole('dialog', { name: 'Pull the corners onto the book' })).toBeVisible();
  // The sheet has slid in: only then do the places measured stay.
  await sheet.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const view = await sheet.locator('.corners-view').boundingBox();
  if (!view) throw new Error('No photo.');
  for (const [i, name] of ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'].entries()) {
    const grip = await sheet.getByRole('button', { name }).boundingBox();
    const to = CORNERS[i];
    if (!grip || !to) throw new Error('No corner.');
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(view.x + to[0] * view.width, view.y + to[1] * view.height, { steps: 3 });
    await page.mouse.up();
  }
  // Seen without scrolling, also on a small screen.
  await expect(sheet.getByRole('button', { name: 'Use photo' })).toBeInViewport({ ratio: 1 });
  await sheet.getByRole('button', { name: 'Use photo' }).click();
  await expect(sheet).toHaveCount(0);
}

/** The colours at the four corners of a cover shown: none of the table's green may be left. */
const cornersOf = (cover: Locator) =>
  cover.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [20, 30];
    const context = canvas.getContext('2d');
    context?.drawImage(img, 0, 0, 20, 30);
    return [[1, 1], [18, 1], [18, 28], [1, 28]].map(([x = 0, y = 0]) => {
      const [r = 0, g = 0, b = 0] = context?.getImageData(x, y, 1, 1).data ?? [];
      return r > 150 && g < 90 ? 'red' : b > 150 && g < 110 ? 'blue' : `${String(r)},${String(g)},${String(b)}`;
    });
  });
const STRAIGHT = ['red', 'red', 'blue', 'blue'];

test('FR-BOOK-018: a crooked photo becomes the cover of a book typed in, and serves the group', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  await page.goto('/add');
  await page.getByRole('searchbox').fill('Het stille huis');
  await page.getByRole('button', { name: /yourself/i }).click();
  await photograph(page, page.getByRole('button', { name: 'Photograph the cover' }));
  const cover = page.locator('.cover-photo img.cover');
  expect(await cornersOf(cover)).toEqual(STRAIGHT);
  await page.getByRole('button', { name: 'For later', exact: true }).click();
  await page.getByRole('button', { name: 'Save for later' }).click();

  // Ben adds the same book: the cover comes along.
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  await startBook(ben, { title: 'Het stille huis', ring: 'europe' });
  await ben.goto('/activity');
  expect(await cornersOf(ben.getByRole('article').locator('img.cover').first())).toEqual(STRAIGHT);
  await context.close();
});

test('FR-BOOK-018: a photo on the page of one\'s own book and when editing it, changed and removed', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const book = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  await page.goto(`/activity/book/${book}`);
  await photograph(page, page.getByRole('button', { name: 'Photograph the cover' }));
  const cover = page.locator('.cover-photo img.cover');
  await expect(cover).toBeVisible();
  expect(await cornersOf(cover)).toEqual(STRAIGHT);

  // Someone else's book has no camera.
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  await ben.goto(`/activity/book/${book}`);
  await expect(ben.locator('.book-head img.cover')).toBeVisible();
  await expect(ben.locator('.cover-badge')).toHaveCount(0);
  await context.close();

  // When editing: taken away, and kept so once saved.
  await page.goto('/me');
  await page.getByRole('button', { name: /^Kitchen/ }).first().click();
  await page.getByRole('button', { name: 'Edit book' }).click();
  await page.getByRole('button', { name: 'Change cover photo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click();
  await expect(cover).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.goto(`/activity/book/${book}`);
  await expect(page.getByRole('button', { name: 'Photograph the cover' })).toBeVisible();
  await expect(cover).toHaveCount(0);
});

test('FR-BOOK-018: the corners move with the keyboard; a file that is no picture is refused', async ({ page }) => {
  await signUp(page, 'Ada');
  const book = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  await page.goto(`/activity/book/${book}`);
  await page.getByRole('button', { name: 'Photograph the cover' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Choose from photos').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nothing') });
  await expect(sheet.getByRole('alert')).toContainText('couldn’t open');
  await sheet.getByLabel('Take a photo').setInputFiles({ name: 'book.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  const grip = sheet.getByRole('button', { name: 'Top left corner' });
  const before = await grip.boundingBox();
  await grip.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Math.round(((await grip.boundingBox())?.x ?? 0) - (before?.x ?? 0))).toBeGreaterThan(8);
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toHaveCount(0);
});
