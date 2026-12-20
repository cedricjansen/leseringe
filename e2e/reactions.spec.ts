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
  // Only "add reaction" before anyone reacts (besides the title, which opens the book's page,
  // and the comment button).
  await expect(finished.getByRole('button')).toHaveText(['Pachinko', '', '']);
  await expect(finished.getByRole('button', { name: 'Comments: 0' })).toBeVisible();
  await expect(finished.getByRole('button', { name: /reaction|Ada|You|Ben/ })).toHaveCount(1);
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
