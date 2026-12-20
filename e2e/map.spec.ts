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

  // FR-MAP-004: tapping a book in the list zooms in until its own pin shows.
  await books.getByRole('button', { name: 'Show Der Schwarm (Ada) on the map' }).tap();
  await expect(books.locator('.row')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /books here$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ada finished Der Schwarm' })).toHaveClass(/\bdone\b/);
  await expect(page.getByRole('button', { name: 'Ben is reading Faust' })).toBeVisible();
  await page.getByRole('button', { name: 'Ben is reading Faust' }).dispatchEvent('click');
  await expect(books.locator('.row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Whole world' }).tap();
  await expect(page.getByRole('button', { name: '2 books here' })).toBeVisible();
  await ben.context().close();
});

test('FR-MAP-006: one\'s own pin moves only within the book\'s country', async ({ page }) => {
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE' });
  await page.goto('/map');
  const where = async () =>
    page.evaluate(async () => ((await (await fetch('/api/books/map?group=all')).json()) as { pins: { pin: [number, number] | null }[] }).pins[0]?.pin ?? null);

  await page.getByRole('button', { name: 'Ada is reading Der Schwarm' }).dispatchEvent('click');
  await page.getByRole('region', { name: 'Books here' }).getByRole('button', { name: 'Move pin' }).tap();
  const panel = page.getByRole('region', { name: 'Move the pin' });
  await expect(panel).toContainText('tap a place in Germany');
  const pin = page.getByRole('button', { name: 'Pin of Der Schwarm, drag to move' });
  await expect(pin).toBeVisible();
  await page.waitForTimeout(600);

  // A finger drag, as on an iPhone (touch events, not a mouse).
  const touch = await page.context().newCDPSession(page);
  const drag = async (dx: number, dy: number) => {
    const box = await pin.boundingBox();
    if (!box) throw new Error('no pin');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 8; step++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * step) / 8, y: y + (dy * step) / 8 }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // Far out to the west is France: the pin springs back.
  const before = await pin.boundingBox();
  await drag(-330, 0);
  await expect(panel.getByRole('alert')).toHaveText('The pin stays in Germany.');
  expect(Math.round((await pin.boundingBox())?.x ?? 0)).toBe(Math.round(before?.x ?? 0));
  // A little way, still in Germany.
  await drag(25, 30);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  // Right after a finger leaves the screen the browser holds back the next tap for a moment.
  await page.waitForTimeout(300);
  await panel.getByRole('button', { name: 'Save' }).tap();
  const dropped = await pin.boundingBox();
  await expect(panel).toHaveCount(0);
  const moved = await where();
  expect(moved).not.toBeNull();
  // The pin shows at its new place at once, without a reload.
  const shown = page.getByRole('button', { name: 'Ada is reading Der Schwarm' });
  await expect
    .poll(async () => {
      const box = await shown.boundingBox();
      return box && dropped ? Math.hypot(box.x + box.width / 2 - (dropped.x + dropped.width / 2), box.y + box.height / 2 - (dropped.y + dropped.height / 2)) : 999;
    })
    .toBeLessThan(3);

  // Others see it there too after a reload; it can go back to its automatic place.
  // The map's credit stays visible beside the panel.
  await expect(page.locator('.maplibregl-ctrl-attrib-button')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Ada is reading Der Schwarm' }).dispatchEvent('click');
  await page.getByRole('region', { name: 'Books here' }).getByRole('button', { name: 'Move pin' }).tap();
  await page.getByRole('region', { name: 'Move the pin' }).getByRole('button', { name: 'Automatic place' }).tap();
  await expect(page.getByRole('region', { name: 'Move the pin' })).toHaveCount(0);
  expect(await where()).toBeNull();
});

test('FR-MAP-003: the group switcher and zoom buttons over the map are frosted, so the map shows through blurred', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Book Club');
  await page.goto('/map');
  await expect(page.getByRole('region', { name: "World map with everyone's books" })).toBeVisible();
  for (const selector of ['.map-over .group-pill', '.map-zoom']) {
    expect(await page.locator(selector).evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  }
});
