import { devices, expect, test, type Page } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

/** A finger pulling the main area down from its top, as touch events. */
async function pullDown(page: Page, distance: number): Promise<void> {
  await page.evaluate(async (by) => {
    const main = document.getElementById('main');
    if (!main) throw new Error('no main');
    const at = (y: number) => {
      const init = { identifier: 1, target: main, clientX: 200, clientY: y };
      return typeof Touch === 'function' ? [new Touch(init)] : [init];
    };
    const fire = (type: string, y: number | null) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: y === null ? [] : at(y) });
      main.dispatchEvent(event);
    };
    fire('touchstart', 150);
    for (let step = 1; step <= 10; step++) {
      fire('touchmove', 150 + (by * step) / 10);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    fire('touchend', null);
  }, distance);
}

test('NFR-UX-009: pulling Activity down from the top reloads it, with the rings as loader', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);

  await page.goto('/activity');
  // The app is ready (past its start screen) once the tab's title shows.
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  await finishBook(ben, await startBook(ben, { title: 'Pulled In', ring: 'asia' }), { rating: 4 });
  // Not there until the screen asks again.
  await expect(page.getByRole('button', { name: 'Pulled In', exact: true })).toHaveCount(0);

  await pullDown(page, 260);
  await expect(page.getByRole('status', { name: 'Reloading' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pulled In', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('status', { name: 'Reloading' })).toHaveCount(0);
  await ben.context().close();
});

test('NFR-UX-009: a short pull does nothing', async ({ page }) => {
  await signUp(page);
  await page.goto('/activity');
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/books/board')) asked++;
  });
  await pullDown(page, 80);
  await page.waitForTimeout(500);
  expect(asked).toBe(0);
});
