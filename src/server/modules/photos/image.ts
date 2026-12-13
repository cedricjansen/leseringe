import sharp from 'sharp';

/** The photo's side in pixels: sharp on phones at the largest size the app shows (96 px, 3x). */
export const PHOTO_SIZE = 320;
/** Formats accepted, recognised by their content, not by what the upload claims. */
const FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Larger images are refused before they are decoded (no decompression bombs). */
const MAX_PIXELS = 50_000_000;

export class NotAPhotoError extends Error {}

/**
 * NFR-SEC-010: turns an upload into the stored photo: checks its real type and size, turns it
 * upright, crops it square around the middle, and encodes a new JPEG. Nothing of the upload's
 * metadata (location, camera, date) is kept.
 */
export async function makePhoto(upload: Buffer): Promise<Buffer> {
  let format: string | undefined;
  try {
    ({ format } = await sharp(upload, { limitInputPixels: MAX_PIXELS }).metadata());
  } catch {
    throw new NotAPhotoError('Not an image.');
  }
  if (!format || !FORMATS.has(format)) throw new NotAPhotoError('Not a JPEG, PNG or WebP image.');
  try {
    return await sharp(upload, { limitInputPixels: MAX_PIXELS, failOn: 'error' })
      .rotate()
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: 'cover', position: 'attention' })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new NotAPhotoError('The image could not be read.');
  }
}
