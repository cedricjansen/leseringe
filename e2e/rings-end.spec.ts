import { expect, test } from '@playwright/test';
import { finishBook, signUp, startBook } from './helpers.ts';

test('NFR-UI-016: pages end with the five grey rings, not covered by the bars; the map has none', async ({ page }) => {
  await signUp(page, 'Ada');
  const id = await startBook(page, { title: 'Kitchen', ring: 'asia' });
  for (const address of ['/add', '/group', '/me', `/activity/book/${id}`]) {
    await page.goto(address);
    const rings = page.locator('.rings-footer');
    await expect(rings).toHaveCount(1);
    await expect(rings.locator('circle')).toHaveCount(5);
    await page.waitForTimeout(500);
    await page.locator('#main').evaluate((main) => main.scrollTo(0, main.scrollHeight));
    await page.waitForTimeout(500);
    const covered = await rings.evaluate((element) => {
      const bars = Array.from(document.querySelectorAll('.tabbar, .status-bar'));
      const { bottom } = element.getBoundingClientRect();
      return bars.some((bar) => bar.getBoundingClientRect().top < bottom);
    });
    expect(covered, address).toBe(false);
  }
  await page.goto('/map');
  await expect(page.getByRole('region', { name: "World map with everyone's books" })).toBeVisible();
  await expect(page.locator('.rings-footer')).toHaveCount(0);
});

test('FR-BOARD-012: the timeline\'s line writes the rings after the oldest entry; an empty one ends in the footer', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/activity');
  await expect(page.locator('.rings-footer')).toHaveCount(1);
  for (const title of ['A', 'B', 'C', 'D']) await finishBook(page, await startBook(page, { title, ring: 'asia' }));
  await page.reload();
  const line = page.locator('.timeline-end');
  await expect(line).toHaveCount(1);
  await expect(page.locator('.rings-footer')).toHaveCount(0);
  // It waits until it is seen, and goes on exactly where the timeline ends.
  await expect(line).toHaveAttribute('data-written', 'part');
  const gap = await page.evaluate(() => {
    const [timeline, end] = [document.querySelector('.tl'), document.querySelector('.timeline-end')].map((e) => e?.getBoundingClientRect());
    return { below: (end?.top ?? 0) - (timeline?.bottom ?? 0), left: (end?.left ?? 0) - (timeline?.left ?? 0), right: (end?.right ?? 0) - window.innerWidth };
  });
  expect(gap).toEqual({ below: 0, left: 0, right: 0 });
  await line.scrollIntoViewIfNeeded();
  await expect(line).toHaveAttribute('data-written', 'all', { timeout: 8000 });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await line.scrollIntoViewIfNeeded();
  await expect(line).toHaveAttribute('data-written', 'all', { timeout: 1000 });
});
