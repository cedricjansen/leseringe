import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { confirmSheet, signUp, startBook } from './helpers.ts';

// A picture as a phone might offer it: wider than high, larger than needed; left half red, right half blue.
const picture = () =>
  sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#ff0000' } })
    .composite([{ input: { create: { width: 800, height: 1000, channels: 3, background: '#0000ff' } }, left: 800, top: 0 }])
    .png()
    .toBuffer();

test('FR-PROF-002, FR-ACC-006, NFR-SEC-010: a profile photo set in "Edit profile", shown on Me, the board and the map', async ({ page }) => {
  await signUp(page, 'Ada');
  await startBook(page, { title: 'Der Schwarm', ring: 'europe', country: 'DE' });
  await page.goto('/me');
  // The photo itself, with its camera badge, leads there as well as the button.
  await page.getByRole('button', { name: 'Your profile photo' }).click();
  const card = page.getByRole('dialog', { name: 'Edit profile' });
  // Without a photo: the initial.
  await expect(card.locator('span.avatar')).toHaveText('A');
  await card.getByLabel('Add photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await picture() });
  // First placed in the circle, right in the sheet: a finger drag moves the picture.
  const editor = card.locator('.photo-crop');
  const view = editor.getByRole('img', { name: 'Your photo in its circle' });
  await expect(view).toBeVisible();
  // Hovering waits until the sheet has finished rising.
  await view.hover({ position: { x: 130, y: 130 } });
  const box = await view.boundingBox();
  if (!box) throw new Error('no view');
  await page.mouse.move(box.x + 130, box.y + 130);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 130, { steps: 5 });
  await page.mouse.up();
  await editor.getByLabel('Zoom').fill('2');
  await expect(editor.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await editor.getByRole('button', { name: 'Use photo' }).tap();
  await expect(editor).toHaveCount(0);
  // Moved to the right half and zoomed in: the saved photo is blue to its left edge.
  const { user } = (await (await page.request.get('/api/auth/session')).json()) as { user: { id: string } };
  const saved = await page.request.get(`/api/photos/${user.id}`);
  const { data, info } = await sharp(await saved.body()).raw().toBuffer({ resolveWithObject: true });
  const left = (info.height / 2) * info.width * info.channels + 4 * info.channels;
  expect([data[left], data[left + 2]].map((v) => (v ?? 0) > 128)).toEqual([false, true]);
  const photo = card.locator('img.avatar');
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(320);
  await expect(card.getByText('Change photo')).toBeVisible();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.profile-head img.avatar')).toBeVisible();

  // Shown wherever the person appears.
  await page.getByRole('button', { name: 'Activity' }).tap();
  await expect(page.locator('.ev .who img.avatar').first()).toBeVisible();
  await page.goto('/map');
  await expect(page.getByRole('button', { name: 'Ada is reading Der Schwarm' }).locator('img.pin-photo')).toBeVisible();

  // Removed: the initial again.
  await page.goto('/me');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await card.getByRole('button', { name: 'Remove photo' }).tap();
  await confirmSheet(page, 'Remove photo');
  await expect(card.locator('span.avatar')).toHaveText('A');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.profile-head span.avatar')).toHaveText('A');
});

test('FR-PROF-002: a file that is no picture is refused with a clear message', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/me');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await page.getByRole('dialog', { name: 'Edit profile' }).getByLabel('Add photo').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.getByRole('alert')).toContainText('We couldn’t open this picture.');
});

test('FR-ACC-003, FR-ACC-006: an empty name cannot be saved', async ({ page }) => {
  await signUp(page, 'Ada');
  await page.goto('/me');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit profile' });
  await sheet.getByLabel('Display name').fill('   ');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Ada', exact: true })).toBeVisible();
});
