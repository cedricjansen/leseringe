import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers.ts';

/**
 * A pretend camera: a canvas with a real EAN-13 barcode of `code`, drawn the standard way, given
 * to the app as the camera's picture. Its track is kept so a test can see whether it was stopped.
 */
async function camera(page: Page, code: string | 'denied') {
  await page.addInitScript((value) => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
    const R = L.map((p) => [...p].map((b) => (b === '0' ? '1' : '0')).join(''));
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const tracks: MediaStreamTrack[] = [];
    (window as unknown as { cameraTracks: MediaStreamTrack[] }).cameraTracks = tracks;
    navigator.mediaDevices.getUserMedia = async () => {
      if (value === 'denied') throw new DOMException('No.', 'NotAllowedError');
      const digits = [...value].map(Number);
      const parity = PARITY[digits[0] ?? 0] ?? '';
      let bits = '101';
      for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[digits[i] ?? 0];
      bits += '01010';
      for (let i = 7; i <= 12; i++) bits += R[digits[i] ?? 0];
      bits += '101';
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const context = canvas.getContext('2d');
      const draw = () => {
        if (!context) return;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, 1280, 720);
        context.fillStyle = '#000';
        const module = 8;
        const left = (1280 - bits.length * module) / 2;
        [...bits].forEach((bit, i) => bit === '1' && context.fillRect(left + i * module, 220, module, 280));
      };
      draw();
      setInterval(draw, 100);
      const stream = canvas.captureStream(10);
      tracks.push(...stream.getTracks());
      return stream;
    };
  }, code);
}

const stopped = (page: Page) => page.evaluate(() => (window as unknown as { cameraTracks: MediaStreamTrack[] }).cameraTracks.every((t) => t.readyState === 'ended'));

test('FR-BOOK-013: the scan button reads the ISBN on the back, searches it, and stops the camera', async ({ page }) => {
  await signUp(page);
  await camera(page, '9780307271082');
  const searched: string[] = [];
  await page.route('**/api/books/search?**', (route) => {
    searched.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    return route.fulfill({ json: { failed: false, results: [{ title: 'Americanah', author: 'Chimamanda Ngozi Adichie', coverUrl: null, year: 2013, isbn: '9780307271082' }] } });
  });
  await page.goto('/add');
  await page.getByRole('search').getByRole('button', { name: 'Scan barcode' }).click();
  // The scanner reads the code, closes, and the ISBN is searched as one.
  await expect(page.getByLabel('Search title, author, ISBN or DOI')).toHaveValue('9780307271082', { timeout: 15_000 });
  await expect(page.getByRole('dialog', { name: 'Scan the barcode' })).toHaveCount(0);
  await expect(page.getByText('ISBN recognised')).toBeVisible();
  // FR-LIST-002: the book in hand: keep it for later, or start it.
  const inHand = page.locator('.scanned');
  await expect(inHand).toContainText('Americanah');
  // Reading it now is the first, blue button; keeping it the second, grey one.
  await expect(inHand.getByRole('button')).toHaveText(['Start reading now', 'Save for later']);
  await expect(inHand.getByRole('button', { name: 'Start reading now' })).toHaveCSS('background-color', 'rgb(0, 122, 255)');
  await expect(inHand.getByRole('button', { name: 'Save for later' })).toHaveCSS('color', 'rgb(0, 122, 255)');
  // The buttons keep their distance from the cover and from each other.
  const gaps = await inHand.evaluate((card) => {
    const boxes = [...card.children].map((e) => e.getBoundingClientRect());
    return boxes.slice(1).map((box, i) => box.top - (boxes[i]?.bottom ?? 0));
  });
  expect(gaps).toHaveLength(2);
  expect(gaps[0]).toBeGreaterThanOrEqual(16);
  expect(gaps[1]).toBeGreaterThanOrEqual(8);
  await inHand.getByRole('button', { name: 'Save for later' }).click();
  await expect(inHand.getByRole('button', { name: 'On your list' })).toBeVisible();
  expect(searched).toEqual(['9780307271082']);
  // The camera is used only while the scanner is open.
  expect(await stopped(page)).toBe(true);
});

test('FR-BOOK-013: another barcode is not taken for an ISBN; Close stops the camera', async ({ page }) => {
  await signUp(page);
  await camera(page, '4006381333931');
  await page.goto('/add');
  await page.getByRole('button', { name: 'Scan barcode' }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan the barcode' });
  await expect(scanner.getByRole('status')).toHaveText('That barcode isn’t a book’s ISBN. Try the one on the back cover.', { timeout: 15_000 });
  await expect(scanner.getByRole('button', { name: 'Close scanner' })).toBeFocused();
  await scanner.getByRole('button', { name: 'Close scanner' }).click();
  await expect(scanner).toHaveCount(0);
  expect(await stopped(page)).toBe(true);
  await expect(page.getByLabel('Search title, author, ISBN or DOI')).toHaveValue('');
});

test('FR-BOOK-013: without camera access the scanner says how to allow it, and Escape closes it', async ({ page }) => {
  await signUp(page);
  await camera(page, 'denied');
  await page.goto('/add');
  await page.getByRole('button', { name: 'Scan barcode' }).click();
  const scanner = page.getByRole('dialog', { name: 'Scan the barcode' });
  await expect(scanner.getByRole('alert')).toContainText('Allow it in Settings › Safari › Camera, or type the ISBN.');
  await page.keyboard.press('Escape');
  await expect(scanner).toHaveCount(0);
});
