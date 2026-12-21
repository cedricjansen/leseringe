import { describe, expect, it } from 'vitest';
import { isbnFromBarcode } from './scan.ts';

describe('FR-BOOK-013: a book\'s barcode is its ISBN', () => {
  it('takes EAN-13 codes starting 978 or 979 with the right check digit', () => {
    expect(isbnFromBarcode('9780307271082')).toBe('9780307271082');
    expect(isbnFromBarcode('9791032305690')).toBe('9791032305690');
  });
  it('refuses other barcodes and a wrong check digit', () => {
    expect(isbnFromBarcode('4006381333931')).toBeNull();
    expect(isbnFromBarcode('9780307271083')).toBeNull();
    expect(isbnFromBarcode('978030727108')).toBeNull();
  });
});
