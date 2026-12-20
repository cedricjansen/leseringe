import { z } from 'zod';

/** NFR-SEC-004 and FR-ACC-003 length limits, in characters. */
export const LIMITS = {
  title: 200,
  author: 100,
  review: 500,
  groupName: 40,
  displayName: 40,
  /** FR-COMMENT-001. */
  comment: 1000,
} as const;

// Control characters (C0, DEL, C1) and characters that change text direction or hide text.
// eslint-disable-next-line no-control-regex -- matching control characters is the purpose here.
const CONTROL = /[\u{0000}-\u{0008}\u{000B}\u{000C}\u{000E}-\u{001F}\u{007F}-\u{009F}]/gu;
const LINE_BREAKS = /[\r\n\u{2028}\u{2029}\t]/gu;
const DIRECTION = /[\u{061C}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{2066}-\u{206F}\u{FEFF}]/gu;

/**
 * NFR-SEC-003: removes control and text-direction characters, normalises to NFC and trims.
 * Single-line text also loses line breaks and tabs (turned into spaces, then collapsed).
 */
export function cleanText(value: string, options: { multiline?: boolean } = {}): string {
  let text = value.normalize('NFC').replace(DIRECTION, '');
  if (options.multiline) {
    text = text.replace(/\r\n?/g, '\n').replace(/[\u{2028}\u{2029}\t]/gu, ' ').replace(/\n{3,}/g, '\n\n');
  } else {
    text = text.replace(LINE_BREAKS, ' ').replace(/ {2,}/g, ' ');
  }
  return text.replace(CONTROL, '').trim();
}

/** Length in characters as people count them (code points), not UTF-16 units. */
export function characterCount(value: string): number {
  return Array.from(value).length;
}

/**
 * A text input: cleaned first, then checked for length (NFR-SEC-002, NFR-SEC-003). Raw input
 * far beyond the limit is refused before cleaning.
 */
export function text(max: number, options: { min?: number; multiline?: boolean } = {}) {
  const min = options.min ?? 1;
  return z
    .string()
    .max(max * 8)
    .transform((value) => cleanText(value, options))
    .refine((value) => characterCount(value) >= min, { message: `Must be at least ${String(min)} characters.` })
    .refine((value) => characterCount(value) <= max, { message: `Must be at most ${String(max)} characters.` });
}

/** An ID in a route parameter or body. */
export const id = z.uuid();
