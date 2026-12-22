import { devices, expect, test } from '@playwright/test';
import { finishBook, groupLink, signUp, startBook } from './helpers.ts';

test('FR-STATS-001, FR-STATS-002, FR-STATS-004, FR-STATS-010, FR-STATS-011: the group\'s widgets below its members', async ({ page, browser }) => {
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  await finishBook(page, await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE', pages: 1000 }));
  await finishBook(page, await startBook(page, { title: 'Kitchen', ring: 'asia', country: 'JP', pages: 234 }));
  await startBook(ben, { title: 'Americanah', ring: 'africa', country: 'NG' });

  await page.goto('/group');
  const reading = page.getByRole('region', { name: 'Reading now' });
  await expect(reading).toBeAttached();
  // Below the members, which stay where they are.
  const members = await page.getByRole('button', { name: /Ben/ }).first().boundingBox();
  const widget = await reading.boundingBox();
  expect(widget?.y ?? 0).toBeGreaterThan((members?.y ?? 0) + (members?.height ?? 0));

  // FR-STATS-011: the hint scrolls there and goes.
  const hint = page.getByRole('button', { name: '1,234 pages and more' });
  await hint.tap();
  await expect(reading).toBeInViewport({ ratio: 0.9 });
  await expect(hint).toBeHidden();

  await expect(page.getByRole('region', { name: 'pages read' })).toContainText('from 2 books');
  await expect(page.getByRole('region', { name: 'pages read' }).getByRole('img', { name: '1,234' })).toBeAttached();
  const kilometres = page.getByRole('region', { name: 'km travelled' });
  await kilometres.scrollIntoViewIfNeeded();
  await expect(kilometres.getByRole('button')).toHaveAttribute('data-comparison', /:(round|line|row|time)$/);
  // The count ends at the total that screen readers hear from the start.
  const total = (await kilometres.locator('.widget-number .visually-hidden').textContent()) ?? '';
  expect(Number(total.replace(/\D/g, ''))).toBeGreaterThan(8000);
  await expect(kilometres.locator('.widget-number [aria-hidden]')).toHaveText(total);

  // FR-STATS-010: the pin opens the map at that book, the cover its page.
  await reading.getByRole('button', { name: 'Show “Americanah” on the map' }).tap();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('region', { name: /Nigeria/ })).toBeVisible();
  await page.goto('/group');
  await reading.getByRole('button', { name: 'Americanah, read by Ben' }).tap();
  await expect(page).toHaveURL(/\/group\/book\//);
});

test('FR-STATS-006: with reduced motion the numbers stand at their end at once; an empty group says so', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  await page.goto('/group');
  await expect(page.getByRole('region', { name: 'Reading now' })).toContainText('Nobody is reading a book right now');
  await expect(page.getByRole('region', { name: 'pages read' })).toContainText('Finish a book to start counting.');
  await finishBook(page, await startBook(page, { title: 'A', ring: 'europe', country: 'DE' }));
  await finishBook(page, await startBook(page, { title: 'B', ring: 'europe', country: 'FR' }));
  await page.reload();
  const kilometres = page.getByRole('region', { name: 'km travelled' });
  await kilometres.scrollIntoViewIfNeeded();
  const total = (await kilometres.locator('.widget-number .visually-hidden').textContent()) ?? '';
  await expect(kilometres.locator('.widget-number [aria-hidden]')).toHaveText(total, { timeout: 1000 });
});

test('FR-STATS-003, FR-STATS-009: a member\'s journey on the schematic map, and the regions still unread', async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page, 'Ada');
  const link = await groupLink(page, 'Readers');
  const ben = await (await browser.newContext(devices['iPhone 15'])).newPage();
  await ben.goto('/');
  await signUp(ben, 'Ben', link);
  for (const [title, ring, country] of [['Der Schwarm', 'europe', 'DE'], ['Kitchen', 'asia', 'JP'], ['Faust', 'europe', 'DE'], ['Pedro Páramo', 'americas', 'MX']] as const) await finishBook(page, await startBook(page, { title, ring, country }));
  await finishBook(ben, await startBook(ben, { title: 'Americanah', ring: 'africa', country: 'NG' }));

  await page.goto('/group');
  const travelled = (await page.getByRole('region', { name: 'km travelled' }).locator('.widget-number .visually-hidden').textContent()) ?? '';
  const journey = page.getByRole('region', { name: 'Journey' });
  await journey.scrollIntoViewIfNeeded();
  // FR-STATS-011: past the first widget, also after a jump, the hint is gone.
  await expect(page.locator('.scroll-hint')).toBeHidden();
  // Starts with the viewer: three places, the two German books share a pin with a count.
  await expect(journey.getByRole('combobox', { name: 'Whose journey' }).locator('option:checked')).toHaveText('Ada');
  await expect(journey.locator('.journey-pin')).toHaveCount(3);
  await expect(journey.locator('.journey-pin text')).toHaveText('2');
  await expect(journey.getByRole('listitem')).toHaveText([/^Der Schwarm, Germany/, /^Kitchen, Japan/, /^Faust, Germany/, /^Pedro Páramo, Mexico/]);
  await expect(journey.locator('.journey-route')).toHaveAttribute('d', /^M/);
  await expect(journey).toContainText('Stop 4 of 4 · Mexico');
  // A tap on a pin names its books in turn; the arrows go from stop to stop.
  const german = journey.locator('.journey-pin', { has: page.locator('text') });
  await german.locator('text').click();
  await expect(journey).toContainText('Stop 1 of 4 · Germany');
  await german.locator('text').click();
  await expect(journey).toContainText('Stop 3 of 4 · Germany');
  await journey.getByRole('button', { name: 'Previous stop' }).tap();
  await expect(journey).toContainText('Stop 2 of 4 · Japan');
  await journey.getByRole('combobox', { name: 'Whose journey' }).selectOption({ label: 'Ben' });
  await expect(journey.locator('.journey-pin')).toHaveCount(1);
  await expect(journey).toContainText('Stop 1 of 1 · Nigeria');

  // Everyone's books as one journey, in the order they were finished.
  await journey.getByRole('combobox', { name: 'Whose journey' }).selectOption({ label: 'Whole group' });
  await expect(journey.locator('.journey-pin')).toHaveCount(4);
  await expect(journey).toContainText('Ben · Stop 5 of 5 · Nigeria');
  // FR-STATS-004: the kilometres widget counts this same journey.
  await expect(journey.locator('.journey-km .visually-hidden')).toContainText(travelled);

  // FR-STATS-009: Western Europe, East Asia, Central America and West Africa are read.
  await page.getByRole('region', { name: 'Unexplored' }).getByRole('button').tap();
  const sheet = page.getByRole('dialog', { name: 'Unexplored' });
  await expect(sheet.getByRole('listitem')).toHaveCount(16);
  await expect(sheet.getByRole('heading', { name: /Oceania/ })).toContainText('nothing read yet');
  await expect(sheet.getByText('East Asia', { exact: true })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).tap();

  await journey.getByRole('button', { name: /Americanah/ }).tap();
  await expect(page).toHaveURL(/\/group\/book\//);
});

test('FR-STATS-005, FR-STATS-007, FR-STATS-008, FR-STATS-012: departure board, book tower, passport and the detour', async ({ page }) => {
  // The books never stand up here (FR-STATS-013 has a test of its own).
  await page.addInitScript(() => {
    const random = Math.random.bind(Math);
    Math.random = () => 0.2 + random() * 0.8;
  });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  for (const [title, ring, country] of [['A', 'europe', 'DE'], ['B', 'asia', 'JP'], ['C', 'europe', 'BA'], ['D', 'africa', 'NG'], ['E', 'americas', 'MX'], ['F', 'asia', 'JP']] as const) await finishBook(page, await startBook(page, { title, ring, country, pages: 1400 }));
  await page.goto('/group');

  // FR-STATS-012: Germany, Japan and back to Bosnia was a detour.
  // It shows where a comparison has no joke, so after a few taps.
  const space = page.getByRole('region', { name: 'km travelled' });
  await expect(async () => {
    await space.getByRole('button').tap();
    await expect(space).toContainText(/[\d,]+ km of that was a detour/, { timeout: 200 });
  }).toPass();

  // FR-STATS-007: 8,400 pages are 42 cm; each tap compares with something else.
  const tower = page.getByRole('region', { name: 'Book tower' });
  await tower.scrollIntoViewIfNeeded();
  await expect(tower).toContainText('About 42 cm');
  await expect(tower.locator('.tower-book')).toHaveCount(6);
  const shown = [await tower.locator('[data-thing]').getAttribute('data-thing')];
  for (let i = 0; i < 4; i++) {
    await tower.getByRole('button').tap();
    await expect(tower.locator('[data-thing]')).not.toHaveAttribute('data-thing', shown.at(-1) ?? '');
    shown.push(await tower.locator('[data-thing]').getAttribute('data-thing'));
  }
  expect(new Set(shown).size).toBe(5);

  // FR-STATS-005: the letters end on the names; screen readers get them whole.
  const board = page.getByRole('region', { name: 'Top countries' });
  await board.scrollIntoViewIfNeeded();
  await expect(board.getByRole('listitem')).toHaveText(['Japan: 2 books', 'Bosnia & Herzegovina: 1 book', 'Germany: 1 book', 'Mexico: 1 book', 'Nigeria: 1 book']);
  await expect(board.locator('.departure').first()).toContainText(/JAPAN\s*2$/);

  // FR-STATS-008: opens by itself; five stamps on two pages; pages turn by tap and by swipe.
  const passport = page.getByRole('region', { name: 'Passport' });
  await passport.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await expect(passport.getByRole('img', { name: /^Germany/ })).toBeVisible();
  await expect(passport.getByText('Countries visited')).toBeVisible();
  // Both open pages are the same height.
  const heights = await passport.locator('.leaf-face').evaluateAll((faces) => faces.map((face) => (face as HTMLElement).offsetHeight));
  expect(new Set(heights).size).toBe(1);
  await passport.getByRole('button', { name: 'Next page' }).tap();
  await expect(passport.getByRole('img', { name: /^Mexico/ })).toBeVisible();
  await expect(passport.getByRole('button', { name: 'Next page' })).toBeDisabled();
  await passport.getByRole('button', { name: 'Previous page' }).tap();
  await expect(passport.getByText('Tap a page to turn it')).toBeVisible();
});

test('FR-STATS-013: standing books say so below the comparison, never over it, in every language and on a narrow phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Always the one time in five.
  await page.addInitScript(() => {
    const random = Math.random.bind(Math);
    Math.random = () => random() * 0.199;
  });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  for (const [title, ring] of [['A', 'europe'], ['B', 'asia'], ['C', 'africa']] as const) await finishBook(page, await startBook(page, { title, ring, pages: 400 }));
  for (const [language, tower, notices] of [
    ['en', 'Book tower', /Lying down, it’s (only )?6\scm|Stacked properly, it’s 6\scm/],
    ['de', 'Bücherturm', /Liegend sind es nur 6\scm|Liegend sind es 6\scm|gestapelt sind es 6\scm/],
    ['es', 'Torre de libros', /Acostados son (solo )?6\scm|apilados son 6\scm/],
    ['is', 'Bókaturn', /Liggjandi eru þær (bara )?6\scm|staflað eru þær 6\scm/],
  ] as const) {
    const kept = await page.request.put('/api/auth/language', { headers: { origin: 'http://localhost:4317' }, data: { language } });
    expect(kept.ok()).toBe(true);
    for (const width of [393, 320]) {
      await page.setViewportSize({ width, height: 660 });
      await page.goto('/group');
      const card = page.getByRole('region', { name: tower });
      await card.scrollIntoViewIfNeeded();
      const seen = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const notice = card.locator('.tower-notice');
        await expect(notice).toHaveText(notices);
        seen.add((await notice.textContent()) ?? '');
        // 3 books of 21 cm.
        await expect(card.locator('.tower-height')).toContainText('63');
        const problems = await card.evaluate((element) => {
          const box = (selector: string) => (element.querySelector(selector) as HTMLElement).getBoundingClientRect();
          const [frame, tower_, height, comparison, note] = [element.getBoundingClientRect(), box('.tower'), box('.tower-height'), box('.tower-comparison'), box('.tower-notice')];
          const found: string[] = [];
          if (height.top < tower_.bottom) found.push('height over tower');
          if (comparison.top < height.bottom - 1) found.push('comparison over height');
          if (note.top < comparison.bottom) found.push('notice over comparison');
          if (note.bottom > frame.bottom - 8) found.push('notice leaves the card');
          if (Array.from(element.querySelectorAll('.tower-notice, .tower-comparison')).some((e) => e.scrollWidth > e.clientWidth + 1)) found.push('words cut off');
          for (const drawn of element.querySelectorAll('.tower > *')) {
            const { left, right } = drawn.getBoundingClientRect();
            if (left < frame.left + 2 || right > frame.right - 2) found.push('drawing leaves the card');
          }
          return found;
        });
        expect(problems, `${language} ${String(width)}`).toEqual([]);
        await card.getByRole('button').tap();
      }
      expect(seen.size).toBe(3);
    }
  }
});

test('FR-STATS-015: the journey counts its kilometres as the plane travels, and shows the shortest one instead', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  for (const [title, ring, country] of [['A', 'europe', 'DE'], ['B', 'asia', 'JP'], ['C', 'europe', 'FR']] as const) await finishBook(page, await startBook(page, { title, ring, country }));
  await page.goto('/group');
  const journey = page.getByRole('region', { name: 'Journey' });
  const total = journey.locator('.journey-km .visually-hidden');
  const running = journey.locator('.journey-km b');
  const number = async (of: typeof total) => Number(((await of.textContent()) ?? '').replace(/\D/g, ''));
  const asRead = await number(total);
  expect(asRead).toBeGreaterThan(15_000);

  // It runs: read again and again until it stands at the total, it only ever grows.
  await journey.scrollIntoViewIfNeeded();
  const seen: number[] = [];
  await expect(async () => {
    seen.push(await number(running));
    expect(seen.at(-1)).toBe(asRead);
  }).toPass({ intervals: [100], timeout: 12_000 });
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(new Set(seen).size).toBeGreaterThan(4);

  // The shortest way goes to Japan last (or first): the two in Europe are neighbours.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const offer = (await journey.getByRole('button', { name: /^Save [\d,]+ km$/ }).textContent()) ?? '';
  await journey.getByRole('button', { name: offer }).tap();
  await expect(journey).toContainText('Shortest route');
  const shortest = await number(total);
  expect(shortest).toBeLessThan(asRead);
  await expect(running).toHaveText(new Intl.NumberFormat('en').format(shortest));
  expect(offer).toBe(`Save ${new Intl.NumberFormat('en').format(asRead - shortest)} km`);
  await expect(journey.locator('.journey-route-read')).toHaveCount(1);
  await expect(journey.getByRole('listitem').nth(1)).not.toContainText('Japan');

  // The whole group has its own, too; alone it is the same journey.
  await journey.getByRole('combobox', { name: 'Whose journey' }).selectOption({ label: 'Whole group' });
  expect(await number(total)).toBe(shortest);
  await journey.getByRole('button', { name: 'Reading order' }).tap();
  await expect(running).toHaveText(new Intl.NumberFormat('en').format(asRead));
  await expect(journey.locator('.journey-route-read')).toHaveCount(0);
});

test('FR-STATS-014: each tap compares the kilometres with something else in space; nothing around it moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // In the order of the list, each joke's own turn included.
  await page.addInitScript(() => {
    Math.random = () => 0.3;
  });
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  for (const [title, ring, country] of [['A', 'europe', 'DE'], ['B', 'asia', 'JP'], ['C', 'europe', 'FR'], ['D', 'africa', 'NG'], ['E', 'americas', 'MX']] as const) await finishBook(page, await startBook(page, { title, ring, country, pages: 400 }));
  for (const [language, width] of [['en', 393], ['de', 393], ['es', 393], ['en', 320], ['de', 320], ['es', 320], ['de', 768], ['is', 393], ['is', 320]] as const) {
    const kept = await page.request.put('/api/auth/language', { headers: { origin: 'http://localhost:4317' }, data: { language } });
    expect(kept.ok()).toBe(true);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/group');
    const card = page.locator('.widget-space');
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('.space-scene')).toBeVisible();
    // All comparisons, one after the other, by tapping.
    const result = await card.evaluate(async (element) => {
      const seen = new Set<string>();
      const problems = new Set<string>();
      const place = () => Array.from(document.querySelectorAll('.widgets > *')).map((e) => `${String(e.getBoundingClientRect().height.toFixed(0))}`).join();
      const before = place();
      for (let i = 0; i < 47; i++) {
        const button = element.querySelector('button');
        if (!button) throw new Error('no button');
        const name = button.dataset['comparison'] ?? '';
        seen.add(name);
        if (place() !== before) problems.add(`${name} moves the page`);
        const frame = element.getBoundingClientRect();
        const parts = Array.from(element.querySelectorAll('.space-scene, .space-words > *')).map((e) => e.getBoundingClientRect());
        parts.slice(1).forEach((part, k) => {
          if (part.top < (parts[k]?.bottom ?? 0) - 1) problems.add(`${name}: words overlap`);
        });
        if ((parts.at(-1)?.bottom ?? 0) > frame.bottom - 8) problems.add(`${name}: words leave the card`);
        for (const e of element.querySelectorAll('.space-words > *')) if (e.scrollWidth > e.clientWidth + 1) problems.add(`${name}: words cut off`);
        for (const text of element.querySelectorAll('.space-scene text')) {
          const { left, right, width: wide } = text.getBoundingClientRect();
          if (wide > 0 && (left < frame.left || right > frame.right)) problems.add(`${name}: "${text.textContent}" leaves the picture`);
        }
        button.click();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      return { seen: seen.size, problems: [...problems] };
    });
    expect.soft(result.problems, `${language} ${String(width)}`).toEqual([]);
    expect.soft(result.seen).toBe(47);
  }
});

test('FR-STATS-006: once the animations are over nothing moves any more, so the phone rests', async ({ page }) => {
  await signUp(page, 'Ada');
  await groupLink(page, 'Readers');
  for (const [title, ring, country] of [['A', 'europe', 'DE'], ['B', 'asia', 'JP'], ['C', 'americas', 'MX']] as const) await finishBook(page, await startBook(page, { title, ring, country, pages: 400 }));
  await page.goto('/group');
  const space = page.getByRole('region', { name: 'km travelled' });
  await space.scrollIntoViewIfNeeded();
  await expect(space.locator('.space-scene')).toHaveClass(/flying/);
  await expect(space.locator('.space-scene')).not.toHaveClass(/flying/, { timeout: 15_000 });
  // Neither what has played nor what is still further down.
  const moving = () => page.evaluate(() => (document.querySelector('.widgets')?.getAnimations({ subtree: true }) ?? []).filter((a) => a.playState === 'running').map((a) => (a.effect as KeyframeEffect).target?.getAttribute('class')));
  await expect.poll(moving, { timeout: 10_000 }).toEqual([]);
});
