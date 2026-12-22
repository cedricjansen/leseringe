import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-BOARD-001, FR-BOARD-003, NFR-UI-011: the group\'s activity as a timeline, newest first, by month', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const pachinko = await startBook(ben, { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia' });
  await finishBook(ben, pachinko, { rating: 5, review: 'Wonderful' });
  await startBook(ben, { title: 'Americanah', ring: 'africa' });

  await page.goto('/activity');
  // Starts and finishes; Ben's first Asia book is also a milestone (FR-BOARD-008), a band of its own.
  const entries = page.locator('article.ev');
  await expect(entries).toHaveCount(3);
  await expect(page.getByRole('article', { name: 'Ben filled their first ring' })).toBeVisible();
  // Newest first; starting and finishing are separate entries, under the month.
  await expect(entries.nth(0)).toContainText('Ben started');
  await expect(entries.nth(0)).toContainText('Americanah');
  await expect(entries.nth(1)).toContainText('Ben finished');
  await expect(entries.nth(1)).toContainText('“Wonderful”');
  await expect(entries.nth(1).getByRole('img', { name: '5 stars' })).toBeVisible();
  await expect(entries.nth(2)).toContainText('Ben started');
  const month = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date());
  await expect(page.getByRole('heading', { name: month })).toBeVisible();
  // The marker: hollow for started, filled for finished.
  await expect(entries.nth(1)).toHaveClass(/\bf\b/);
  await expect(entries.nth(0)).not.toHaveClass(/\bf\b/);
  // NFR-UI-011: a start is a slim line, a finish a card with its "Finished" label; not only colour differs.
  await expect(entries.nth(0)).toContainText('Ben started reading');
  await expect(entries.nth(0).locator('.card')).toHaveCount(0);
  await expect(entries.nth(1)).toContainText('Ben finished a book');
  await expect(entries.nth(1).locator('.card')).toHaveCount(1);
  await expect(entries.nth(1)).toContainText('Finished · Asia');
  await expect(entries.nth(1).locator('.card')).toHaveCSS('background-image', 'none');
  await ben.context().close();
});

test('FR-GROUP-004: one group or all my groups; each entry once; the choice is remembered', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const first = await groupLink(page, 'First');
  const second = await groupLink(page, 'Second');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', first);
  // Ben joins the second group too, with his account.
  await ben.goto(second);
  await ben.getByRole('button', { name: /Join/ }).click();
  await startBook(ben, { title: 'In both groups', ring: 'europe' });

  await page.goto('/activity');
  await page.getByRole('button', { name: /^Switch group/ }).click();
  await page.getByRole('button', { name: /All my groups/ }).click();
  await expect(page.getByRole('button', { name: 'Switch group, now All my groups' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Switch group, now All my groups' })).toBeVisible();
  await page.getByRole('button', { name: /^Switch group/ }).click();
  await page.getByRole('button', { name: /^First/ }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.goto('/group');
  await expect(page.getByRole('button', { name: 'Switch group, now First' })).toBeVisible();
  await ben.context().close();
});

test('FR-STATUS-001, FR-STATUS-003: with no book Add is marked; the row shows the newest book and opens "finish"', async ({ page }) => {
  await signUp(page);
  await page.goto('/activity');
  // Nothing being read: nothing floats, the round Add button carries a dot instead.
  await expect(page.locator('.status-bar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add, pick your next book' }).click();
  await expect(page).toHaveURL(/\/add$/);

  await startBook(page, { title: 'Older', ring: 'europe' });
  await startBook(page, { title: 'Newest', ring: 'oceania' });
  await page.reload();
  const bar = page.getByRole('button', { name: 'Reading now: Newest, Oceania ring. Finish' });
  await expect(bar).toBeVisible();
  await bar.click();
  const sheet = page.getByRole('dialog', { name: 'Mark as finished' });
  await sheet.getByRole('button', { name: '3 stars' }).click();
  await sheet.getByRole('button', { name: 'Mark as finished' }).click();
  // On to the profile, with the ring filled; the bar moves on to the other book.
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Reading now: Older/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
});

test('FR-BOARD-003: older entries load on scroll', async ({ page }) => {
  await signUp(page);
  for (let i = 0; i < 25; i++) await startBook(page, { title: `Book ${String(i)}`, ring: 'asia' });
  // The first page holds 20 entries; the rest is asked for as the end comes into view.
  const older = page.waitForRequest((request) => request.url().includes('/api/books/board?') && request.url().includes('&after='));
  await page.goto('/activity');
  // 25 starts in a row are one bundle (FR-BOARD-009), short enough that the end shows at once.
  await page.locator('.tl-end').scrollIntoViewIfNeeded();
  await older;
  await page.getByRole('button', { name: /^Show all/ }).click();
  const entries = page.locator('.bundle-items article');
  await expect(entries).toHaveCount(25);
  await expect(page.getByRole('article', { name: / started 25 books$/ })).toBeVisible();
  await expect(page.getByRole('main').locator('b', { hasText: /^Book 0$/ })).toBeVisible();
});

test('FR-STATUS-003: "What\'s next?" on Me offers what the group finished and opens Add with it', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Momo', author: 'Michael Ende', ring: 'europe' }), { rating: 5 });
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia' }), { rating: 3 });

  await page.goto('/me');
  const next = page.getByRole('region', { name: "What's next?" });
  await expect(next.getByRole('button')).toHaveText([/Momo/, /Pachinko/, 'Find a book']);
  await expect(page.getByRole('main').getByText('Reading now', { exact: true })).toHaveCount(0);
  await next.getByRole('button', { name: /Momo/ }).click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByRole('main').locator('b', { hasText: 'Momo' })).toBeVisible();
  await expect(page.getByText('Michael Ende')).toBeVisible();
  await page.getByRole('radio', { name: 'Europe' }).click();
  await page.getByRole('combobox', { name: 'Pin on the map' }).fill('Germany');
  await page.getByRole('option', { name: 'Germany' }).click();
  await page.getByLabel('Pages', { exact: true }).fill('304');
  await page.getByRole('button', { name: 'Start reading' }).click();
  await expect(page.getByRole('button', { name: /^Reading now: Momo/ })).toBeVisible();
  await ben.context().close();
});

test('NFR-UX-004: empty Activity and "What\'s next?" say what to do next and offer it', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/me');
  await expect(page.getByRole('region', { name: "What's next?" })).toContainText('Books your groups finish show up here.');
  await page.goto('/activity');
  await expect(page.getByText('Nothing yet. Start a book on the Add tab.')).toBeVisible();
  // NFR-UI-007: a Liquid Glass capsule, like "Show everything" (owner's decision, 21 December 2026).
  const start = page.getByRole('main').getByRole('button', { name: 'Start a book' });
  await expect(start).toHaveCSS('border-radius', '22px');
  expect(await start.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  await start.click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByLabel('Search title, author, ISBN or DOI')).toBeVisible();
});

test('FR-BOARD-009: 3 or more starts in a row by one person are one bundle; opened, each entry keeps its own reactions', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await startBook(page, { title: 'Before', ring: 'europe' });
  for (const title of ['One', 'Two', 'Three']) await startBook(ben, { title, ring: 'asia' });

  await page.goto('/activity');
  const bundle = page.getByRole('article', { name: 'Ben started 3 books' });
  await expect(bundle).toBeVisible();
  await expect(bundle.locator('.cover')).toHaveCount(3);
  // Closed, only the bundle and Ada's own entry show; no single entry of Ben's.
  await expect(page.getByRole('article')).toHaveCount(2);
  const toggle = bundle.getByRole('button', { name: 'Show all 3' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(bundle.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
  const single = page.locator('.bundle-items article');
  await expect(single).toHaveCount(3);
  await expect(single.nth(0)).toContainText('Three');
  await expect(single.nth(2)).toContainText('One');

  // Reactions are never merged: a reaction on one entry stays on that entry.
  await single.nth(1).getByRole('button', { name: 'Add reaction' }).click();
  await page.getByRole('dialog', { name: 'Add reaction' }).getByRole('group', { name: 'Common reactions' }).getByText('👏').click();
  await expect(single.nth(1).getByRole('button', { name: '👏 1: You' })).toBeVisible();
  await expect(single.nth(0).getByRole('button', { name: /👏/ })).toHaveCount(0);
  await expect(single.nth(2).getByRole('button', { name: /👏/ })).toHaveCount(0);
  await expect(single.nth(1).getByRole('button', { name: 'Comments: 0' })).toBeVisible();
  await ben.context().close();
});

test('FR-BOARD-010: filter chips All, Finished, Started, Mentions me; each with its empty state; kept while switching tabs', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Book Club');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await startBook(page, { title: 'Mine', ring: 'europe' });
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia' }));
  await startBook(ben, { title: 'Americanah', ring: 'africa' });

  // Ben mentions Ada in a comment on her entry.
  await ben.goto('/activity');
  const hers = ben.getByRole('article').filter({ hasText: 'Ada started' });
  await hers.getByRole('button', { name: 'Comments: 0' }).click();
  const field = hers.getByRole('textbox', { name: 'Write a comment' });
  await field.click();
  await field.pressSequentially('Tell me, @Ad');
  await hers.getByRole('listbox', { name: 'Mention someone' }).getByRole('button', { name: 'Ada' }).click();
  await hers.getByRole('button', { name: 'Send' }).click();
  await expect(hers.locator('.comment-body')).toContainText('@Ada');

  await page.goto('/activity');
  const chips = page.getByRole('group', { name: 'Show' });
  await expect(chips.getByRole('button')).toHaveText(['All', 'Finished', 'Started', 'Mentions me']);
  // Clear of the group switcher above them.
  const pill = await page.getByRole('button', { name: /^Switch group/ }).boundingBox();
  const row = await chips.boundingBox();
  expect((row?.y ?? 0) - ((pill?.y ?? 0) + (pill?.height ?? 0))).toBeGreaterThanOrEqual(12);
  await expect(chips.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  const entries = page.locator('article.ev');
  await expect(entries).toHaveCount(4);

  await chips.getByRole('button', { name: 'Finished' }).click();
  await expect(chips.getByRole('button', { name: 'Finished' })).toHaveAttribute('aria-pressed', 'true');
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText('Pachinko');

  await chips.getByRole('button', { name: 'Started' }).click();
  await expect(entries).toHaveCount(3);
  await expect(entries.filter({ hasText: 'finished' })).toHaveCount(0);

  await chips.getByRole('button', { name: 'Mentions me' }).click();
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText('Mine');

  // Kept while switching tabs.
  await page.getByRole('button', { name: 'Map' }).click();
  await page.getByRole('button', { name: /^Activity/ }).click();
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Mentions me' })).toHaveAttribute('aria-pressed', 'true');
  await expect(entries).toHaveCount(1);

  // Nobody mentioned Ben: the filter's own empty state, which leads back to everything.
  await ben.goto('/activity');
  await ben.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Mentions me' }).click();
  await expect(ben.getByText('Nobody has mentioned you yet.', { exact: false })).toBeVisible();
  // NFR-UI-007: the way back is a Liquid Glass capsule, like the navigation bar's buttons.
  const back = ben.getByRole('button', { name: 'Show everything' });
  await expect(back).toHaveCSS('border-radius', '22px');
  expect(await back.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  await ben.getByRole('button', { name: 'Show everything' }).click();
  await expect(ben.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  await expect(ben.locator('article.ev')).toHaveCount(4);
  await ben.context().close();
});
