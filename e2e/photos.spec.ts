import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { confirmSheet, signUp, startBook } from './helpers.ts';

// A picture as a phone might offer it: wider than high, larger than needed.
const picture = () => sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#cc6633' } }).png().toBuffer();

test('FR-PROF-002, NFR-SEC-010: a profile photo on the Me screen, the board and the map', async ({ page }) => {
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE' });
  await page.goto('/me');
  const card = page.locator('.photo-card');
  // Without a photo: the initial.
  await expect(card.locator('span.avatar')).toHaveText('A');
  await card.getByLabel('Add photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await picture() });
  const photo = card.locator('img.avatar');
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(320);
  await expect(card.getByText('Change photo')).toBeVisible();

  // Shown wherever the person appears.
  await page.getByRole('button', { name: 'Activity' }).tap();
  await expect(page.locator('.ev-card img.avatar').first()).toBeVisible();
  await page.goto('/map');
  await expect(page.getByRole('button', { name: 'Ada is reading Der Schwarm' }).locator('img.pin-photo')).toBeVisible();

  // Removed: the initial again.
  await page.goto('/me');
  await card.getByRole('button', { name: 'Remove photo' }).tap();
  await confirmSheet(page, 'Remove photo');
  await expect(card.locator('span.avatar')).toHaveText('A');
});

test('FR-PROF-002: a file that is no picture is refused with a clear message', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/me');
  await page.locator('.photo-card').getByLabel('Add photo').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.getByRole('alert')).toContainText('This picture could not be read.');
});

test('FR-ACC-003: the name is changed right next to the photo, and everywhere at once', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/me');
  const name = page.locator('.photo-card').getByLabel('Your name');
  await expect(name).toHaveValue('Ada');
  await name.fill('Ada Lovelace');
  await name.press('Enter');
  await expect(page.locator('.photo-card').getByRole('status')).toHaveText('Name saved.');
  // The account settings below show it too.
  await expect(page.getByLabel('Display name')).toHaveValue('Ada Lovelace');
  await name.fill('   ');
  await name.press('Enter');
  await expect(name).toHaveValue('Ada Lovelace');
});
