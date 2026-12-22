import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-MAP-001 to FR-MAP-004, FR-MAP-007, NFR-UI-012: the group\'s books as pins on a full-screen world map, clustered', async ({ page, browser }) => {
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
  // FR-MAP-001, NFR-UI-012: the credit opens from "Map info", in the one group of map controls.
  const controls = page.getByRole('toolbar', { name: 'Map controls' });
  await expect(controls.getByRole('button')).toHaveText(['', '', '', '']);
  await controls.getByRole('button', { name: 'Map info' }).tap();
  const credit = page.locator('#map-credit');
  await expect(credit).toContainText('OpenStreetMap');
  // Every name stays inside the bubble, and the bubble beside the controls, also on a small phone.
  for (const width of [320, viewport?.width ?? 393]) {
    await page.setViewportSize({ width, height: viewport?.height ?? 740 });
    const fits = await credit.evaluate((bubble) => {
      const b = bubble.getBoundingClientRect();
      const tools = document.querySelector('[role=toolbar]')?.getBoundingClientRect();
      return { left: b.left >= 0, beside: b.right <= (tools?.left ?? 0), names: [...bubble.querySelectorAll('a')].map((a) => a.scrollWidth <= a.clientWidth && a.getBoundingClientRect().right <= b.right) };
    });
    expect(fits).toEqual({ left: true, beside: true, names: [true, true, true, true] });
  }
  await expect(controls.getByRole('button', { name: 'Map info' })).toHaveAttribute('aria-expanded', 'true');
  await controls.getByRole('button', { name: 'Map info' }).tap();
  await expect(page.locator('#map-credit')).toHaveCount(0);

  // FR-MAP-002: a hollow pin for a started book; FR-MAP-004: the two German books form a cluster.
  await expect(page.getByRole('button', { name: 'Ben is reading Americanah' })).not.toHaveClass(/\bdone\b/);
  const cluster = page.getByRole('button', { name: '2 books here' });
  await cluster.tap();
  // FR-MAP-007: a glass sheet, titled with the place and number of books, one card per person.
  const sheet = page.getByRole('region', { name: 'Germany · 2 books' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('article')).toHaveCount(2);
  const ada = sheet.getByRole('article', { name: 'Ada' });
  await expect(ada).toContainText('1 finished');
  // FR-MAP-007: each book with its title, opening its page.
  await expect(ada.getByRole('button', { name: 'Book page: Der Schwarm' }).locator('.map-card-title')).toHaveText('Der Schwarm');
  await expect(sheet.getByRole('article', { name: 'Ben' })).toContainText('1 reading');
  // The next card peeks in at the edge; the sheet is about a third of the screen.
  const screenHeight = viewport?.height ?? 0;
  const sheetBox = await sheet.boundingBox();
  expect(sheetBox?.height ?? 0).toBeLessThan(screenHeight * 0.4);
  const second = await sheet.getByRole('article').nth(1).boundingBox();
  expect((second?.x ?? 0) + 10).toBeLessThan((sheetBox?.x ?? 0) + (sheetBox?.width ?? 0));
  // Dots: one per person, the shown card marked; a dot (or a swipe) brings its card.
  const dots = sheet.getByRole('button', { name: /^Show .* of 2\)$/ });
  await expect(dots).toHaveCount(2);
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
  await sheet.locator('.map-cards').evaluate((track) => track.scrollTo({ left: track.scrollWidth }));
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');
  await dots.nth(0).tap();
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => sheet.locator('.map-cards').evaluate((track) => track.scrollLeft)).toBe(0);
  // NFR-UI-012: the map's controls are never covered.
  for (const button of await controls.getByRole('button').all()) await expect(button).toBeInViewport({ ratio: 1 });

  // FR-MAP-008 was dropped by the owner: no "Zoom in here"; the map's own zoom splits the cluster.
  await expect(sheet.getByRole('button', { name: 'Zoom in here' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).tap();
  await expect(sheet).toHaveCount(0);
  // A double tap beside the cluster zooms in around it, until it splits.
  const twoHere = page.getByRole('button', { name: '2 books here' });
  for (let i = 0; i < 12 && (await twoHere.count()) > 0; i++) {
    const at = await twoHere.boundingBox();
    if (!at) break;
    // Now right, now left of it: always on one side would push it off the screen.
    await page.mouse.dblclick(i % 2 ? at.x - 12 : at.x + at.width + 12, at.y + at.height / 2);
    await page.waitForTimeout(500);
  }
  await expect(page.getByRole('button', { name: /books here$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ada finished Der Schwarm' })).toHaveClass(/\bdone\b/);
  await page.getByRole('button', { name: 'Ben is reading Faust' }).dispatchEvent('click');
  // One person: no dots; nothing left to split.
  const one = page.getByRole('region', { name: 'Germany · 1 book' });
  await expect(one.getByRole('article', { name: 'Ben' })).toBeVisible();
  await expect(one.getByRole('button', { name: /^Show / })).toHaveCount(0);
  await one.getByRole('button', { name: 'Close' }).tap();
  await expect(one).toHaveCount(0);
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
  await page.getByRole('region', { name: 'Germany · 1 book' }).getByRole('button', { name: 'Move pin' }).tap();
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
  await expect(panel.getByRole('alert')).toHaveText('The pin has to stay in Germany.');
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
  // The map's controls and credit stay reachable beside the panel (NFR-UI-012).
  await expect(page.getByRole('button', { name: 'Map info' })).toBeInViewport({ ratio: 1 });
  await page.reload();
  await page.getByRole('button', { name: 'Ada is reading Der Schwarm' }).dispatchEvent('click');
  await page.getByRole('region', { name: 'Germany · 1 book' }).getByRole('button', { name: 'Move pin' }).tap();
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

test('FR-MAP-002, FR-PAGE-001: a book finished from the map shows as finished, and its page from the map scrolls', async ({ page }) => {
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE' });
  await page.goto('/map');
  // Finished from the map's own "Reading now" row.
  await page.getByRole('button', { name: /^Reading now: Der Schwarm/ }).click();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  // FR-RING-002: finishing shows the profile; back on the map, the pin knows the book is finished.
  await expect(page.getByRole('heading', { level: 1, name: 'Me' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Map' }).click();
  await page.getByRole('button', { name: 'Ada finished Der Schwarm' }).dispatchEvent('click');
  const books = page.getByRole('region', { name: 'Germany · 1 book' });
  await expect(books).toContainText('1 finished');

  // FR-MAP-007: with no book being read, the sheet sits just above the tab bar, not over an empty gap.
  const tabs = page.getByRole('navigation', { name: 'Screens' });
  // Measured once the sheet has risen in.
  await expect.poll(() => books.evaluate((el) => el.getAnimations().length)).toBe(0);
  const gap = ((await tabs.boundingBox())?.y ?? 0) - (await books.evaluate((el) => el.getBoundingClientRect().bottom));
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(30);

  // FR-PAGE-001, FR-MAP-007: a cover opens the book's page: the book's page from the map scrolls like any page.
  await books.getByRole('button', { name: 'Book page: Der Schwarm' }).click();
  await expect(page.getByText('You’ve read this')).toBeVisible();
  const main = page.locator('main');
  await expect.poll(() => main.evaluate((m) => getComputedStyle(m).overflowY)).not.toBe('hidden');
  await page.getByRole('button', { name: 'Back to Map' }).click();
  await expect(page.getByRole('region', { name: "World map with everyone's books" })).toBeVisible();
  await expect.poll(() => main.evaluate((m) => getComputedStyle(m).overflowY)).toBe('hidden');
});

test('FR-MAP-002: a book finished meanwhile shows as finished after a refresh, its pin and the open list too', async ({ page }) => {
  await signUp(page, 'Ada');
  const faust = await startBook(page, { title: 'Faust', ring: 'europe', country: 'DE' });
  await page.goto('/map');
  await page.getByRole('button', { name: 'Ada is reading Faust' }).dispatchEvent('click');
  const books = page.getByRole('region', { name: 'Germany · 1 book' });
  await expect(books).toContainText('1 reading');
  // Finished elsewhere (another device); a pull to refresh asks again (NFR-UX-009).
  await finishBook(page, faust);
  await page.evaluate(() => window.dispatchEvent(new Event('leseringe:refresh')));
  await expect(page.getByRole('button', { name: 'Ada finished Faust' })).toHaveClass(/\bdone\b/);
  await expect(books).toContainText('1 finished');
  await page.getByRole('button', { name: 'Ada finished Faust' }).dispatchEvent('click');
  await expect(books).toContainText('1 finished');
});

test('FR-MAP-007: a card shows at most four books, two to a line; past that the three newest and "+N more"', async ({ page }) => {
  await signUp(page, 'Ada');
  for (const title of ['Der Schwarm', 'Die Blechtrommel', 'Faust', 'Der Prozess', 'Siddhartha', 'Momo']) await startBook(page, { title, ring: 'europe', country: 'DE' });
  await page.goto('/map');
  await page.getByRole('button', { name: '6 books here' }).tap();
  const card = page.getByRole('region', { name: 'Germany · 6 books' }).getByRole('article', { name: 'Ada' });
  const titles = card.locator('.map-card-title');
  await expect(titles).toHaveText(['Momo', 'Siddhartha', 'Der Prozess']);
  const more = card.getByRole('button', { name: '+3 more' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  // Two to a line: the fourth place, "+3 more", sits beside the third book.
  const third = await titles.nth(2).boundingBox();
  const moreBox = await more.boundingBox();
  expect(Math.abs((moreBox?.y ?? 0) + (moreBox?.height ?? 0) / 2 - ((third?.y ?? 0) + (third?.height ?? 0) / 2))).toBeLessThan(12);
  await more.tap();
  await expect(titles).toHaveCount(6);
  await card.getByRole('button', { name: 'Show fewer' }).tap();
  await expect(titles).toHaveCount(3);
});
