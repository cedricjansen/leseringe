import { devices, expect, test, type Page } from '@playwright/test';
import { groupLink, signUp, startBook } from './helpers.ts';

/** How far each visible row that scrolls sideways could also be moved up and down. */
const upAndDown = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main *, .sheet *')]
      .filter((el) => el.offsetParent !== null && getComputedStyle(el).overflowX === 'auto' && el.id !== 'main' && el.tagName !== 'TEXTAREA')
      .map((el) => ({ row: el.className, by: getComputedStyle(el).overflowY === 'hidden' ? 0 : el.scrollHeight - el.clientHeight })),
  );

test('FR-STATS-010, NFR-UI-017: rows that scroll sideways do not move up and down, also with other people\'s bookmarks', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  for (const title of ['Momo', 'Pachinko', '1Q84', 'Circe']) await startBook(ben, { title, ring: 'europe' });
  await context.close();
  await page.request.post('/api/books/list', { headers: { origin: 'http://localhost:4317' }, data: { title: 'Dune' } });

  await page.goto('/group');
  await expect(page.locator('.now-reading .bookmark').first()).toBeVisible();
  expect(await upAndDown(page)).toContainEqual({ row: 'now-reading', by: 0 });
  // The bookmark keeps its whole touch area inside the row, not cut off at its edge.
  const inside = await page.locator('.now-reading').evaluate((row) => {
    const mark = row.querySelector('.bookmark')?.getBoundingClientRect();
    return mark ? row.getBoundingClientRect().bottom - mark.bottom : -1;
  });
  expect(inside).toBeGreaterThanOrEqual(0);

  for (const address of ['/group', '/activity', '/add', '/me', '/map']) {
    await page.goto(address);
    await expect(page.locator('.tabbar')).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const { row, by } of await upAndDown(page)) expect.soft(by, `${address} ${row}`).toBeLessThanOrEqual(0);
  }
});
