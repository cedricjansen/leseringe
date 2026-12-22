import { devices, expect, test } from '@playwright/test';
import { confirmSheet, finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-COMMENT-001, FR-COMMENT-002, FR-COMMENT-004, FR-COMMENT-006, FR-COMMENT-007: comment in place under an entry, reply, react, edit, delete', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(ben, await startBook(ben, { title: 'Pachinko', ring: 'asia' }), { rating: 5 });

  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  // FR-COMMENT-007: the button opens the thread in place, without bringing up the keyboard.
  await entry.getByRole('button', { name: 'Comments: 0' }).click();
  const field = entry.getByRole('textbox', { name: 'Write a comment' });
  await expect(field).toBeVisible();
  await expect(field).not.toBeFocused();
  // The field takes the row; Send stays as wide as its word (it once took the whole row).
  const fieldBox = await field.boundingBox();
  const sendBox = await entry.getByRole('button', { name: 'Send' }).boundingBox();
  if (!fieldBox || !sendBox) throw new Error('not laid out');
  expect(fieldBox.width).toBeGreaterThan(sendBox.width * 2);
  expect(sendBox.width).toBeLessThan(120);
  // The comment bubble sits in the middle of its button, in line with the reaction button.
  const sides = await entry.getByRole('button', { name: /^Comments/ }).evaluate((el) => {
    const b = el.getBoundingClientRect();
    const i = el.querySelector('svg')?.getBoundingClientRect();
    const r = el.parentElement?.querySelector('.reacts')?.getBoundingClientRect();
    return i && r ? { left: Math.round(i.left - b.left), right: Math.round(b.right - i.right), top: Math.round(b.top - r.top), height: Math.round(b.height - r.height) } : null;
  });
  expect(sides).toEqual({ left: sides?.right, right: sides?.left, top: 0, height: 0 });
  await field.fill('Was it worth it?\nhttps://example.com');
  await entry.getByRole('button', { name: 'Send' }).click();
  await expect(entry.locator('.comment-body')).toHaveText('Was it worth it?\nhttps://example.com');
  // Links stay text.
  await expect(entry.locator('.comment-body a')).toHaveCount(0);
  await expect(entry.getByRole('button', { name: 'Comments: 1' })).toBeVisible();
  // Tapping again closes it.
  await entry.getByRole('button', { name: 'Comments: 1' }).click();
  await expect(field).toHaveCount(0);

  // Ben replies; the reply names what it answers. Reply brings the keyboard.
  await ben.goto('/activity');
  const his = ben.getByRole('article').filter({ hasText: 'Ben finished' });
  await his.getByRole('button', { name: 'Comments: 1' }).click();
  await his.getByRole('button', { name: 'Reply' }).click();
  await expect(his.getByRole('textbox', { name: 'Write a comment' })).toBeFocused();
  await expect(his.getByText('Replying to Ada')).toBeVisible();
  await his.getByRole('textbox', { name: 'Write a comment' }).fill('Absolutely.');
  await his.getByRole('button', { name: 'Send' }).click();
  await expect(his.getByRole('blockquote', { name: 'Answers Ada' }).or(his.locator('blockquote.answers'))).toContainText('Was it worth it?');
  // FR-COMMENT-006: reactions on comments.
  await his.locator('.comment').first().getByRole('button', { name: 'Add reaction' }).click();
  await ben.getByRole('dialog', { name: 'Add reaction' }).getByRole('group', { name: 'Common reactions' }).getByText('👍').click();
  await expect(his.locator('.comment').first().getByRole('button', { name: '👍 1: You' })).toBeVisible();

  // FR-COMMENT-004: Ada edits her comment, then deletes it; the reply keeps it as "Comment deleted".
  await page.reload();
  await entry.getByRole('button', { name: 'Comments: 2' }).click();
  const mine = entry.locator('.comment').first();
  await mine.getByRole('button', { name: 'Edit' }).click();
  await entry.getByRole('textbox', { name: 'Edit comment' }).fill('Was it good?');
  await entry.getByRole('button', { name: 'Save' }).click();
  await expect(mine).toContainText('Was it good?');
  await expect(mine).toContainText('edited');
  await mine.getByRole('button', { name: 'Delete' }).click();
  await confirmSheet(page, 'Delete');
  await expect(entry.locator('.comment').first()).toContainText('Comment deleted');
  await expect(entry.locator('.comment')).toHaveCount(2);
  // Ben cannot edit or delete Ada's comments; only his own.
  await ben.reload();
  await his.getByRole('button', { name: 'Comments: 1' }).click();
  await expect(his.getByRole('button', { name: 'Edit' })).toHaveCount(1);
  await ben.context().close();
});

test('FR-COMMENT-007, FR-COMMENT-003: the last two show first; the book page gathers the threads', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  const book = await startBook(ben, { title: 'Momo', ring: 'europe' });
  await finishBook(ben, book, { rating: 4 });
  for (const body of ['One', 'Two', 'Three']) {
    const answer = await page.request.post(`/api/books/${book}/comments/finished`, { headers: { origin: 'http://localhost:4317' }, data: { body } });
    expect(answer.status()).toBe(201);
  }

  await page.goto('/activity');
  const entry = page.getByRole('article').filter({ hasText: 'Ben finished' });
  await entry.getByRole('button', { name: 'Comments: 3' }).click();
  await expect(entry.locator('.comment-body')).toHaveText(['Two', 'Three']);
  await entry.getByRole('button', { name: 'Show 1 earlier comment' }).click();
  await expect(entry.locator('.comment-body')).toHaveText(['One', 'Two', 'Three']);

  await page.getByRole('main').getByRole('button', { name: 'Momo', exact: true }).first().click();
  const thread = page.locator('.page-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread.locator('.comment-body')).toHaveText(['One', 'Two', 'Three']);
  await ben.context().close();
});

test('NFR-UX-004: the comment field shows its hint on one line in every language, and grows with the words', async ({ page }) => {
  await signUp(page, 'Ada');
  await finishBook(page, await startBook(page, { title: 'Kitchen', ring: 'asia' }));
  for (const [language, width] of [['en', 393], ['de', 393], ['es', 393], ['de', 320], ['es', 320]] as const) {
    await page.setViewportSize({ width, height: 700 });
    await page.request.put('/api/auth/language', { headers: { origin: 'http://localhost:4317' }, data: { language } });
    await page.goto('/activity');
    await page.locator('article.ev.f').getByRole('button', { name: /omment|omentar/ }).click();
    const field = page.locator('.composer-row textarea');
    await expect(field).toBeVisible();
    // The hint, measured as text of the same font, fits between the field's edges.
    const { text, room, height, content } = await field.evaluate((el: HTMLTextAreaElement) => {
      const style = getComputedStyle(el);
      const pen = document.createElement('canvas').getContext('2d');
      if (pen) pen.font = style.font;
      return { text: pen?.measureText(el.placeholder).width ?? 0, room: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), height: el.clientHeight, content: el.scrollHeight };
    });
    expect(text, `${language} ${String(width)}`).toBeGreaterThan(40);
    expect(text, `${language} ${String(width)}`).toBeLessThanOrEqual(room);
    expect(content).toBeLessThanOrEqual(height);
    await field.fill('One line of words after another, more than fit beside the button');
    expect(await field.evaluate((el) => el.clientHeight)).toBeGreaterThan(height + 15);
  }
});

test('FR-COMMENT-003: a book several people read has one conversation: one list by time, one field, replies stay with their entry', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const context = await browser.newContext(devices['iPhone 15']);
  const ben = await context.newPage();
  await signUp(ben, 'Ben', link);
  const his = await startBook(ben, { title: 'Pachinko', ring: 'asia' });
  await finishBook(ben, his);
  const mine = await startBook(page, { title: 'Pachinko', ring: 'asia' });
  await finishBook(page, mine);
  const on = (book: string) => async () => ((await (await page.request.get(`/api/books/${book}/comments/finished`)).json()) as { comments: { body: string }[] }).comments.map((c) => c.body);

  // The one field is there before the first comment; opened from Ben's entry, it writes there.
  await page.goto(`/activity/book/${his}`);
  const thread = page.locator('.page-thread');
  const field = thread.getByRole('textbox', { name: 'Write a comment' });
  await expect(field).toHaveCount(1);
  await field.fill('First, to Ben');
  await thread.getByRole('button', { name: 'Send' }).click();
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben']);
  // On a single entry nobody needs to be told whose it is.
  await expect(thread.getByText('on Ben’s entry')).toHaveCount(0);

  // Opened from Ada's entry: the same conversation, new comments go to hers.
  await page.goto(`/activity/book/${mine}`);
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben']);
  await field.fill('Second, on mine');
  await thread.getByRole('button', { name: 'Send' }).click();
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben', 'Second, on mine']);
  await expect(thread.getByText('on Ben’s entry')).toHaveCount(1);

  // A reply joins the entry of the comment it answers, wherever the page was opened from.
  await thread.locator('.comment').first().getByRole('button', { name: 'Reply' }).click();
  await field.fill('Third, a reply');
  await thread.getByRole('button', { name: 'Send' }).click();
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben', 'Third, a reply', 'Second, on mine']);
  await expect.poll(on(his)).toEqual(['First, to Ben', 'Third, a reply']);
  await expect.poll(on(mine)).toEqual(['Second, on mine']);

  // Editing and deleting change only that comment.
  await thread.locator('.comment').nth(2).getByRole('button', { name: 'Edit' }).click();
  await thread.getByRole('textbox', { name: 'Edit comment' }).fill('Second, changed');
  await thread.getByRole('button', { name: 'Save' }).click();
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben', 'Third, a reply', 'Second, changed']);
  await thread.locator('.comment').nth(1).getByRole('button', { name: 'Delete' }).click();
  await confirmSheet(page, 'Delete');
  await expect(thread.locator('.comment-body')).toHaveText(['First, to Ben', 'Second, changed']);

  // Ben sees the same, with Ada's comment on his entry named as his.
  await ben.goto(`/activity/book/${his}`);
  await expect(ben.locator('.page-thread .comment-body')).toHaveText(['First, to Ben', 'Second, changed']);
  await expect(ben.locator('.page-thread').getByText('on your entry')).toHaveCount(1);
  await ben.locator('.page-thread').scrollIntoViewIfNeeded();
  await context.close();
});

test('FR-COMMENT-009, NFR-UX-010: replies stand under their comment with arrow and quote; the bars step aside while writing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  const book = await startBook(page, { title: 'Momo', ring: 'europe' });
  const post = async (body: string, answers?: string) => {
    const answer = await page.request.post(`/api/books/${book}/comments/started`, { headers: { origin: 'http://localhost:4317' }, data: { body, ...(answers ? { answers } : {}) } });
    return ((await answer.json()) as { comments: { id: string; body: string }[] }).comments.find((c) => c.body === body)?.id ?? '';
  };
  const one = await post('One');
  for (let i = 0; i < 8; i++) await post(`Between ${String(i)}`);
  await post('Answer', await post('Reply', one));

  await page.goto(`/activity/book/${book}`);
  const thread = page.locator('.page-thread');
  const bodies = thread.locator('.comment-body');
  await expect(bodies.nth(0)).toHaveText('One');
  await expect(bodies.nth(1)).toHaveText('Reply');
  await expect(bodies.nth(2)).toHaveText('Answer');
  await expect(bodies.nth(3)).toHaveText('Between 0');
  await expect(thread.locator('.comment.reply')).toHaveCount(2);
  await expect(thread.locator('.reply-arrow')).toHaveCount(2);
  // Each arrow starts under the photo of the one it answers: Reply under One, Answer under Reply.
  const middle = (n: number) => thread.locator('.comment').nth(n).locator('.avatar').first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.left + b.width / 2; });
  const start = (n: number) => thread.locator('.comment').nth(n).locator('.reply-arrow').evaluate((el) => el.getBoundingClientRect().left + 1);
  expect(await start(1)).toBeCloseTo(await middle(0), 0);
  expect(await start(2)).toBeCloseTo(await middle(1), 0);
  expect(await middle(2)).toBeGreaterThan(await middle(1));
  // However deep the exchange, the text keeps its room.
  let last = await post('Deep 0', one);
  for (let i = 1; i < 6; i++) last = await post(`Deep ${String(i)}`, last);
  await page.reload();
  const deepest = thread.locator('.comment').filter({ has: page.locator('.comment-body', { hasText: 'Deep 5' }) });
  await expect(deepest.locator('.reply-arrow.down')).toHaveCount(1);
  expect(await deepest.locator('.bubble').evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(170);

  // Writing: the bars go, the field quotes what it answers; leaving the field brings them back.
  const bar = page.locator('.tabbar');
  await expect(bar).toBeVisible();
  await thread.locator('.comment').nth(0).getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(bar).toBeHidden();
  await expect(page.locator('.status-bar')).toBeHidden();
  await expect(thread.locator('.replying-quote')).toHaveText('Replying to AdaOne');
  await thread.getByRole('textbox', { name: 'Write a comment' }).fill('Later reply');
  // Send works at once and keeps the field.
  await thread.getByRole('button', { name: 'Send' }).click();
  await expect(bodies.nth(9)).toHaveText('Later reply');
  await expect(bar).toBeHidden();
  await thread.getByRole('textbox', { name: 'Write a comment' }).blur();
  await expect(bar).toBeVisible();

  // A tap on the quote leads to the comment.
  await page.locator('#main').evaluate((main) => main.scrollTo(0, main.scrollHeight));
  await thread.locator('.comment').nth(9).locator('blockquote button').click();
  await expect(thread.locator('.comment').nth(0)).toHaveClass(/found/);
  await expect(thread.locator('.comment').nth(0)).toBeInViewport();
  await expect(thread.locator('.comment.found')).toHaveCount(0);
  expect(await page.locator('#main').evaluate((main) => main.scrollWidth - main.clientWidth)).toBe(0);
});

test('FR-BOOK-019: a long review opens with "Read more", on Activity and on the book\'s page', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  const book = await startBook(page, { title: 'Momo', ring: 'europe' });
  await finishBook(page, book, { review: `${'wonderful '.repeat(40)}end` });
  for (const address of ['/activity', `/activity/book/${book}`]) {
    await page.goto(address);
    const review = page.locator('.review:visible').first();
    await expect(review).toContainText('wonderful…”');
    await page.getByRole('button', { name: 'Read more' }).click();
    await expect(review).toContainText('wonderful end”');
    await page.getByRole('button', { name: 'Show less' }).click();
    await expect(review).toContainText('wonderful…”');
    expect(new URL(page.url()).pathname).toBe(address);
  }
});
