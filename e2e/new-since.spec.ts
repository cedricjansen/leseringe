import { devices, expect, test } from '@playwright/test';
import { groupLink, signUp, startBook } from './helpers.ts';

test('FR-BOARD-007: a dot on Activity for others\' new entries, and the divider above them; opening Activity clears the dot', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await startBook(ben, { title: 'Seen Before', ring: 'asia' });

  // Ada's first visit: no divider yet.
  await page.goto('/activity');
  await expect(page.getByRole('button', { name: 'Seen Before', exact: true })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'New since your last visit' })).toHaveCount(0);
  // One's own entries never make a dot.
  await startBook(page, { title: 'My Own', ring: 'europe' });
  await page.goto('/map');
  await expect(page.getByRole('button', { name: 'Activity, new activity' })).toHaveCount(0);

  await startBook(ben, { title: 'Brand New', ring: 'africa' });
  await page.goto('/map');
  const tab = page.getByRole('button', { name: 'Activity, new activity' });
  await expect(tab).toBeVisible();
  await tab.click();
  const divider = page.getByRole('separator', { name: 'New since your last visit' });
  await expect(divider).toBeVisible();
  // The divider sits right above Ben's new entry.
  const next = page.locator('.new-divider + article');
  await expect(next).toContainText('Brand New');
  await expect(page.getByRole('button', { name: 'Activity, new activity' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Map' }).click();
  await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeVisible();
  await ben.context().close();
});
