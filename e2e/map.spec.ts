import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-MAP-001 to FR-MAP-004: the group\'s books as pins on a full-screen world map, clustered', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const schwarm = await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE' });
  await finishBook(page, schwarm);
  await startBook(ben, { title: 'Faust', ring: 'europe', country: 'DE' });
  await startBook(ben, { title: 'Americanah', ring: 'africa', country: 'NG' });

  await page.goto('/map');
  // FR-MAP-003: the map fills the screen, behind the bars.
  const map = page.getByRole('region', { name: "World map with everyone's books" });
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  const viewport = page.viewportSize();
  expect(box).toMatchObject({ x: 0, y: 0, width: viewport?.width, height: viewport?.height });
  // FR-MAP-001: attribution is shown (folded into its button until tapped).
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenStreetMap');

  // FR-MAP-002: a hollow pin for a started book; FR-MAP-004: the two German books form a cluster.
  await expect(page.getByRole('button', { name: 'Ben is reading Americanah' })).not.toHaveClass(/\bdone\b/);
  const cluster = page.getByRole('button', { name: '2 books here' });
  await cluster.tap();
  const books = page.getByRole('region', { name: 'Books here' });
  await expect(books.locator('.row')).toHaveCount(2);
  await expect(books).toContainText('Der Schwarm');
  await expect(books).toContainText('Ada · finished');
  await expect(books).toContainText('Ben · started');

  // Zooming in on it splits the cluster; the finished book's pin is filled. (While the map
  // zooms, a cluster is briefly replaced by the next zoom level's.)
  await expect(page.getByRole('button', { name: /books here$/ })).toHaveCount(1);
  const finished = page.getByRole('button', { name: 'Ada finished Der Schwarm' });
  for (let i = 0; i < 40 && (await finished.count()) === 0; i++) {
    const at = (await page.getByRole('button', { name: /books here$/ }).count()) > 0 ? await page.getByRole('button', { name: /books here$/ }).first().boundingBox() : null;
    if (at) {
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.wheel(0, -300);
    }
    await page.waitForTimeout(300);
  }
  await expect(page.getByRole('button', { name: 'Ada finished Der Schwarm' })).toHaveClass(/\bdone\b/);
  await expect(page.getByRole('button', { name: 'Ben is reading Faust' })).toBeVisible();
  await page.getByRole('button', { name: 'Ben is reading Faust' }).dispatchEvent('click');
  await expect(books.locator('.row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Whole world' }).tap();
  await expect(page.getByRole('button', { name: '2 books here' })).toBeVisible();
  await ben.context().close();
});
