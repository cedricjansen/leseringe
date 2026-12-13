/** The longest side sent to the server; it makes the final, smaller photo itself (NFR-SEC-010). */
export const UPLOAD_SIDE = 1024;

/** The size an image is drawn at so its longest side is at most `max`. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Turns a picked picture (also an iPhone's HEIC) into a JPEG of at most 1024 px, upright, before
 * it is sent: a phone photo of several megabytes becomes a few hundred kilobytes. Throws if
 * the browser cannot read it.
 */
export async function shrinkForUpload(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, UPLOAD_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas.');
    context.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Not encoded.'))), 'image/jpeg', 0.9));
  } finally {
    bitmap.close();
  }
}
