import { reencode } from '../../core/image.ts';

/** The photo's side in pixels: sharp on phones at the largest size the app shows (96 px, 3x). */
export const PHOTO_SIZE = 320;

/** NFR-SEC-010: a profile photo from an upload: square, around what matters in it. */
export const makePhoto = (upload: Buffer): Promise<Buffer> => reencode(upload, { width: PHOTO_SIZE, height: PHOTO_SIZE, position: 'attention' });
