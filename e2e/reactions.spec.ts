import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-BOARD-002, FR-BOARD-005, FR-BOARD-006, FR-BOARD-004: react with any emoji from the picker, see who reacted, take it back', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const pachinko = await startBook(ben, { title: 'Pachinko', ring: 'asia' });
  await finishBook(ben, pachinko);

  await page.goto('/activity');
  const finished = page.getByRole('article').filter({ hasText: 'Ben finished' });
  // Only "add reaction" before anyone reacts (besides the photo, which opens the profile, the title, which opens the book's page,
  // the comment button and the bookmark).
  await expect(finished.getByRole('button')).toHaveText(['B', 'Pachinko', '', '', '']);
  await expect(finished.getByRole('button', { name: 'Comments: 0' })).toBeVisible();
  await expect(finished.getByRole('button', { name: /reaction|\d: / })).toHaveCount(1);
  await finished.getByRole('button', { name: 'Add reaction' }).tap();
  const sheet = page.getByRole('dialog', { name: 'Add reaction' });
  await sheet.getByRole('group', { name: 'Common reactions' }).getByText('👏').tap();
  await expect(sheet).toHaveCount(0);
  const clap = finished.getByRole('button', { name: '👏 1: You' });
  await expect(clap).toHaveAttribute('aria-pressed', 'true');

  // FR-BOARD-006: any emoji from the picker's groups, which scroll sideways; nothing is typed.
  await finished.getByRole('button', { name: 'Add reaction' }).tap();
  await expect(sheet.getByRole('textbox')).toHaveCount(0);
  const grid = sheet.locator('.emoji-scroll');
  await expect(sheet.getByRole('region', { name: 'Smileys' })).toBeVisible();
  expect(await grid.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await sheet.getByRole('group', { name: 'Emoji groups' }).getByRole('button', { name: 'Animals & nature' }).tap();
  await expect(sheet.getByRole('group', { name: 'Emoji groups' }).getByRole('button', { name: 'Animals & nature' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('region', { name: 'Animals & nature' }).getByText('🦄').tap();
  await expect(finished.getByRole('button', { name: '🦄 1: You' })).toBeVisible();

  // Ben reacts too and sees who reacted by pressing and holding.
  await ben.goto('/activity');
  const his = ben.getByRole('article').filter({ hasText: 'Ben finished' });
  await his.getByRole('button', { name: '👏 1: Ada' }).tap();
  await expect(his.getByRole('button', { name: '👏 2: Ada, You' })).toHaveAttribute('aria-pressed', 'true');
  const chip = his.getByRole('button', { name: /^🦄/ });
  // Touch: a long press (pointer down, wait, up) shows the names and does not toggle.
  await chip.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
  await expect(his.locator('.tip')).toHaveCount(0);
  await expect(his.locator('.tip')).toHaveText('🦄 Ada');
  await chip.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
  await chip.dispatchEvent('click');
  await expect(his.locator('.tip')).toHaveCount(0);
  await expect(chip).toHaveAttribute('aria-pressed', 'false');

  // Tapping one's own reaction takes it back; an emoji nobody uses any more goes.
  await page.reload();
  await page.getByRole('article').filter({ hasText: 'Ben finished' }).getByRole('button', { name: '🦄 1: You' }).tap();
  await expect(finished.getByRole('button', { name: /^🦄/ })).toHaveCount(0);
  await expect(finished.getByRole('button', { name: '👏 2: You, Ben' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('article').filter({ hasText: 'Ben finished' }).getByRole('button', { name: /^🦄/ })).toHaveCount(0);
  await ben.context().close();
});

test('FR-BOARD-004: with a mouse, hovering a reaction names who reacted', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await startBook(ben, { title: 'Dune', ring: 'asia' });
  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben started' });
  await entry.getByRole('button', { name: 'Add reaction' }).tap();
  await page.getByRole('dialog', { name: 'Add reaction' }).getByRole('button', { name: '🔥' }).tap();
  const chip = entry.getByRole('button', { name: '🔥 1: You' });
  await chip.dispatchEvent('pointerover', { pointerType: 'mouse' });
  await expect(entry.locator('.tip')).toHaveText('🔥 You');
  await chip.dispatchEvent('pointerout', { pointerType: 'mouse' });
  await expect(entry.locator('.tip')).toHaveCount(0);
  await ben.context().close();
});

test('FR-BOARD-011: a double tap on an entry adds a ❤️ with a heart; it never removes it; one tap on the cover still opens the book', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia' }));
  await startBook(ben, { title: 'Americanah', ring: 'africa' });

  await page.goto('/activity');
  const finished = page.getByRole('article').filter({ hasText: 'Ben finished' });
  await finished.getByText('Min Jin Lee').dblclick();
  await expect(finished.getByRole('button', { name: '❤️ 1: You' })).toHaveAttribute('aria-pressed', 'true');
  await expect(finished.locator('.heart-pop')).toHaveCount(1);
  await expect(finished.locator('.heart-pop')).toHaveCSS('animation-name', 'heart-pop');
  // Only adds: a second double tap leaves it; tapping the reaction takes it back.
  await finished.getByText('Min Jin Lee').dblclick();
  await expect(finished.getByRole('button', { name: '❤️ 1: You' })).toBeVisible();
  await page.reload();
  await expect(finished.getByRole('button', { name: '❤️ 1: You' })).toBeVisible();

  // A double tap on a start's cover adds it too, and does not open the book.
  const started = page.getByRole('article').filter({ hasText: 'Ben started' }).filter({ hasText: 'Americanah' });
  await started.locator('.cover').dblclick();
  await expect(started.getByRole('button', { name: '❤️ 1: You' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Americanah' })).toHaveCount(0);
  // Double taps on the entry's buttons are theirs: no heart on the milestone from its reaction button.
  const milestone = page.getByRole('article', { name: 'Ben filled their first ring' });
  await milestone.getByRole('button', { name: 'Add reaction' }).dblclick();
  await page.keyboard.press('Escape');
  await expect(milestone.getByRole('button', { name: /^❤️/ })).toHaveCount(0);
  // A double tap on the milestone's card adds it.
  await milestone.getByRole('heading').dblclick();
  await expect(milestone.getByRole('button', { name: '❤️ 1: You' })).toBeVisible();

  // One tap on the cover still opens the book's page.
  await started.locator('.cover').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Americanah' })).toBeVisible();
  await ben.context().close();
});

test('FR-BOARD-011: with reduced motion the heart is added without the animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Mine', ring: 'europe' });
  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Mine' });
  await entry.locator('.cover').dblclick();
  await expect(entry.getByRole('button', { name: '❤️ 1: You' })).toBeVisible();
  await expect(entry.locator('.heart-pop')).toHaveCSS('animation-name', 'none');
});
