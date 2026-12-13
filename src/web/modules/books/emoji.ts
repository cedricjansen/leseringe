/**
 * FR-BOARD-005: a reaction is exactly one emoji, of any kind: with skin tone, joined with
 * zero-width joiners (👩‍💻), a flag (🇩🇪, 🏴 with tags) or a keycap (1️⃣). Text, two emojis or an emoji
 * with text are refused. The server checks the same way (src/server/modules/books/emoji.ts).
 */
const EMOJI =
  /^(?:[0-9#*]️?⃣|(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|︎|[\u{E0020}-\u{E007F}])*)$/u;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Longest accepted emoji, in UTF-16 units: long family or flag sequences fit, text does not. */
export const MAX_EMOJI_LENGTH = 32;

export function isEmoji(value: string): boolean {
  if (value.length === 0 || value.length > MAX_EMOJI_LENGTH || !EMOJI.test(value)) return false;
  let count = 0;
  for (const _ of graphemes.segment(value)) if (++count > 1) return false;
  return true;
}
