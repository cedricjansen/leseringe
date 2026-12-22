import { devices, expect, test } from '@playwright/test';
import { confirmSheet, finishBook, groupLink, inviteLink, signUp, startBook } from './helpers.ts';

test('FR-BOOK-004, FR-BOOK-006, FR-RING-002, FR-PROF-001, FR-PROF-003: finish a book with stars and a review; its ring fills, the counts follow', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Things Fall Apart', author: 'Chinua Achebe', ring: 'africa' });
  await page.goto('/me');
  await expect(page.getByRole('img', { name: '0 of 5 rings filled' })).toBeVisible();
  await expect(page.getByText(/· 0\/5 rings filled/)).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: /Things Fall Apart/ }).click();

  await page.getByRole('button', { name: '4 stars' }).click();
  await expect(page.getByRole('button', { name: '4 stars' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Short review (optional)').fill('A classic.');
  await page.getByRole('button', { name: 'Mark as finished' }).click();

  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();
  // FR-PROF-003: the book as a cover with its stars, and the season in numbers.
  const finished = page.getByRole('main').getByRole('button', { name: /Things Fall Apart/ });
  await expect(finished.locator('.cover')).toBeVisible();
  await expect(finished.getByRole('img', { name: '4 stars' })).toBeVisible();
  const stats = page.locator('.stats');
  await expect(stats.locator('div').filter({ hasText: 'Finished' }).locator('dd')).toHaveText('1');
  await expect(stats.locator('div').filter({ hasText: 'Rings' }).locator('dd')).toHaveText('1/5');
  await expect(stats.locator('div').filter({ hasText: 'Avg rating' }).locator('dd')).toHaveText('4.0');
  // FR-STATUS-003: nothing being read any more, so Me offers the next book.
  await expect(page.getByRole('region', { name: "What's next?" })).toBeVisible();
});

test('FR-BOOK-006: finishing works with neither stars nor review', async ({ page }) => {
  await signUp(page);
  await startBook(page, { title: 'Quiet Book', ring: 'oceania' });
  await page.goto('/me');
  await page.getByRole('main').getByRole('button', { name: /Quiet Book/ }).click();
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
});

test('FR-BOOK-008, FR-RING-004: edit, un-finish and delete one\'s own book', async ({ page }) => {
  await signUp(page);
  const first = await startBook(page, { title: 'Typo Titel', ring: 'europe' });
  await finishBook(page, first, { rating: 2 });
  const second = await startBook(page, { title: 'Second Europe', ring: 'europe' });
  await finishBook(page, second);
  await page.goto('/me');
  // Two books for one ring: both kept, the ring counts once.
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: /Typo Titel/ }).click();
  await page.getByLabel('Title').fill('Correct Title');
  await page.getByRole('button', { name: '5 stars' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('main').getByRole('button', { name: /Correct Title/ }).getByRole('img', { name: '5 stars' })).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: /Correct Title/ }).click();
  await page.getByRole('button', { name: 'Mark as not finished' }).click();
  await confirmSheet(page, 'Mark as not finished');
  // Back to "Reading now"; the other book keeps the ring filled.
  await expect(page.getByText(/· 1\/5 rings filled/)).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: /Second Europe/ }).click();
  await page.getByRole('button', { name: 'Delete book' }).click();
  await confirmSheet(page, 'Delete book');
  await expect(page.getByRole('main').getByRole('button', { name: /Second Europe/ })).toHaveCount(0);
  await expect(page.getByText(/· 0\/5 rings filled/)).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Correct Title/ })).toBeVisible();
});

test('FR-PROF-001, FR-PROF-004, NFR-UI-003: the group\'s season together; members by name with dots, open their profile', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  await page.goto('/group');
  await page.getByLabel('Group name').fill('Book Club');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Create invitation link' }).click();
  const link = await inviteLink(page);

  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const book = await startBook(ben, { title: 'Pachinko', ring: 'asia' });
  await finishBook(ben, book, { rating: 5, review: 'Wonderful' });
  await startBook(ben, { title: 'Next One', ring: 'americas' });

  await page.goto('/group');
  // FR-PROF-004: the season together, then the members by name (Ada before Ben), nobody ranked.
  await expect(page.getByText(/^Season \d{4} together$/)).toBeVisible();
  // FR-PROF-006: the season as stacks of rings, read as text.
  await expect(page.getByRole('img', { name: 'Asia: 1 book' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Europe: 0 books' })).toBeVisible();
  const members = page.getByRole('main').getByRole('button', { name: /^(Ada|Ben)/ });
  await expect(members).toHaveCount(2);
  await expect(members.nth(0)).toContainText('Ada (you)');
  const row = page.getByRole('main').getByRole('button', { name: /^Ben/ });
  await expect(row).toContainText('1 finished');
  await expect(row.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { name: 'Ben' })).toBeVisible();
  await expect(page.getByRole('img', { name: '1 of 5 rings filled' })).toBeVisible();
  await expect(page.locator('.cover-title', { hasText: 'Pachinko' })).toBeVisible();
  await expect(page.locator('.cover-title', { hasText: 'Next One' })).toBeVisible();
  // Someone else's books cannot be changed: a cover opens the book's page (FR-PAGE-001), not an editor.
  await page.locator('.cover-item', { hasText: 'Pachinko' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pachinko' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to Group' }).click();
  await page.getByRole('button', { name: 'Back to Book Club' }).click();
  await expect(page.getByRole('main').getByRole('button', { name: /^Ben/ })).toBeVisible();
  await ben.context().close();
});

test('FR-PROF-006: the season as isometric stacks of rings that fall in every time, each a little differently; settings as a glass gear', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Book Club');
  for (const title of ['One', 'Two', 'Three']) await finishBook(page, await startBook(page, { title, ring: 'europe' }));
  await finishBook(page, await startBook(page, { title: 'Four', ring: 'africa' }));
  await page.goto('/group');
  const europe = page.getByRole('img', { name: 'Europe: 3 books' });
  await expect(europe).toBeVisible();
  await expect(europe.locator('.stack-ring')).toHaveCount(3);
  await expect(page.getByRole('img', { name: 'Africa: 1 book' }).locator('.stack-ring')).toHaveCount(1);
  // The rings fall in, each its own way; then they rest, a little off the middle.
  const falls = () => page.locator('.stack-ring').evaluateAll((rings) => rings.map((ring) => ring.getAnimations().map((a) => `${String(a.effect?.getTiming().duration)}`).join()));
  const first = await falls();
  expect(first.filter(Boolean)).toHaveLength(4);
  await page.reload();
  await expect(europe).toBeVisible();
  expect(await falls()).not.toEqual(first);
  await expect.poll(() => page.locator('.stack-ring').evaluateAll((rings) => rings.flatMap((ring) => ring.getAnimations()).length), { timeout: 5000 }).toBe(0);
  // The group's settings: a round glass gear on the title's line, as on Me.
  const gear = page.getByRole('button', { name: 'Group settings' });
  await expect(gear).toHaveClass(/\bglass\b/);
  await gear.click();
  await expect(page.getByRole('heading', { name: 'Group settings' })).toBeVisible();

  // "Reduce motion": the rings lie still.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/group');
  await expect(europe).toBeVisible();
  expect((await falls()).filter(Boolean)).toHaveLength(0);
});

test('FR-PROF-006: a tap on the season drops its rings again', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  await finishBook(page, await startBook(page, { title: 'Pachinko', ring: 'asia' }));
  await page.goto('/group');
  const stacks = page.locator('.season-stacks');
  const falling = () => stacks.evaluate((element) => element.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length);
  await expect(stacks).toBeVisible();
  await expect.poll(falling).toBe(0);
  await stacks.tap();
  expect(await falling()).toBeGreaterThan(0);
  await expect.poll(falling).toBe(0);
});
