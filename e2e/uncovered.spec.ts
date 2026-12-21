import { devices, expect, test, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

/**
 * NFR-UX-006: scrolls the screen to its end and names every button, field and link in it that
 * a tap at its centre would not reach, because something floats over it.
 */
async function coveredAtEnd(page: Page): Promise<string[]> {
  // To the very end: reaching it may load older entries (FR-BOARD-001), so again until nothing more comes.
  let height = -1;
  for (let tries = 0; tries < 6; tries++) {
    const now = await page.locator('#main').evaluate((main) => {
      main.scrollTo(0, main.scrollHeight);
      return main.scrollHeight;
    });
    // Let the bars settle after the scroll (they fold or come back), and older entries arrive.
    await page.waitForTimeout(500);
    if (now === height) break;
    height = now;
  }
  return page.evaluate(() => {
    const main = document.getElementById('main');
    if (!main) return ['no main'];
    const controls = Array.from(main.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [role="button"], .list > .row:last-child'));
    const covered: string[] = [];
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      // Hidden on purpose (e.g. the file input behind "Add photo").
      if (box.width < 2 || box.height < 2) continue;
      // Only what is on the screen at the end of the scroll, below the top bar: anything above
      // it was scrolled past and comes back by scrolling up.
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (y < 100 || y >= window.innerHeight) continue;
      // Scrolled sideways out of view (a row of covers, FR-BOOK-014) comes back by swiping.
      if (x < 0 || x >= window.innerWidth) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(control === hit || control.contains(hit) || hit.contains(control))) {
        covered.push(`${control.tagName}.${control.className.toString()} @${String(Math.round(box.top))} ${control.getAttribute('aria-label') ?? control.textContent?.trim().slice(0, 30) ?? control.tagName} under ${hit?.className.toString() ?? 'nothing'}`);
      }
    }
    return covered;
  });
}

async function everyScreen(page: Page, label: string) {
  for (const tab of ['activity', 'add', 'group', 'me']) {
    await page.goto(`/${tab}`);
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
    await page.waitForTimeout(400);
    expect(await coveredAtEnd(page), `${label}: ${tab}`).toEqual([]);
  }
}

test('NFR-UX-006: no floating element covers a control or the last entry, with and without a book being read', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  for (let i = 0; i < 6; i++) await finishBook(ben, await startBook(ben, { title: `Book ${String(i)}`, ring: 'asia' }), { rating: 4 });
  await ben.context().close();

  await everyScreen(page, 'nothing read');
  const id = await startBook(page, { title: 'Momo', ring: 'europe' });
  for (let i = 0; i < 4; i++) await finishBook(page, await startBook(page, { title: `Mine ${String(i)}`, ring: 'africa' }));
  await everyScreen(page, 'reading');

  // A page below the tab level: editing a finished book ends with "Delete book".
  await finishBook(page, id, { rating: 3 });
  await startBook(page, { title: 'Still reading', ring: 'asia' });
  await page.goto('/me');
  await page.getByRole('main').getByRole('button', { name: /Momo/ }).click();
  await expect(page.getByRole('button', { name: 'Delete book' })).toBeVisible();
  expect(await coveredAtEnd(page), 'edit book').toEqual([]);
});
