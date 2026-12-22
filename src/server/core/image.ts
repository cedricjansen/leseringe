import sharp from 'sharp';

/** Formats accepted, recognised by their content, not by what the upload claims. */
const FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Larger images are refused before they are decoded (no decompression bombs). */
const MAX_PIXELS = 50_000_000;
/** Types a browser may send; what the file really is, `reencode` checks. */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export class NotAPhotoError extends Error {}

/**
 * NFR-SEC-010: turns an upload into the stored photo: checks its real type and size, turns it
 * upright, crops it to the given shape, and encodes a new JPEG. Nothing of the upload's metadata
 * (location, camera, date) is kept.
 */
export async function reencode(upload: Buffer, shape: { readonly width: number; readonly height: number; readonly position: 'attention' | 'centre' }): Promise<Buffer> {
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
      .resize(shape.width, shape.height, { fit: 'cover', position: shape.position })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new NotAPhotoError('The image could not be read.');
  }
}
