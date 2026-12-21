/**
 * FR-BOOK-013: reading a book's barcode (EAN-13, the ISBN) from the camera's picture. The
 * browser's own reader where there is one; otherwise ZXing, loaded only when the scanner opens.
 * Everything happens on the device: no picture leaves it.
 */

/** Reads the barcode in the video's current picture, or null when there is none yet. */
export type Decoder = (video: HTMLVideoElement) => Promise<string | null>;

interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
interface NativeDetectorClass {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

/** The widest picture ZXing is given; larger ones only cost time. */
const WIDTH = 960;

export async function makeDecoder(): Promise<Decoder> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (Native) {
    try {
      if ((await Native.getSupportedFormats()).includes('ean_13')) {
        const detector = new Native({ formats: ['ean_13'] });
        return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
      }
    } catch {
      // Fall through to ZXing.
    }
  }
  const zxing = await import('@zxing/library');
  const reader = new zxing.MultiFormatReader();
  reader.setHints(
    new Map<number, unknown>([
      [zxing.DecodeHintType.POSSIBLE_FORMATS, [zxing.BarcodeFormat.EAN_13]],
      [zxing.DecodeHintType.TRY_HARDER, true],
    ]),
  );
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const { videoWidth: width, videoHeight: height } = video;
    if (!context || width === 0 || height === 0) return null;
    // The band across the middle, where the frame on the screen asks for the barcode.
    const band = Math.round(height * 0.5);
    const scale = Math.min(1, WIDTH / width);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(band * scale);
    context.drawImage(video, 0, Math.round((height - band) / 2), width, band, 0, 0, canvas.width, canvas.height);
    try {
      const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.HTMLCanvasElementLuminanceSource(canvas)));
      return reader.decodeWithState(bitmap).getText();
    } catch {
      return null;
    }
  };
}

/** FR-BOOK-013: a book's barcode is its ISBN-13 (978 or 979, check digit right); null for any other barcode. */
export function isbnFromBarcode(code: string): string | null {
  if (!/^97[89]\d{10}$/.test(code)) return null;
  const sum = [...code].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return sum % 10 === 0 ? code : null;
}
