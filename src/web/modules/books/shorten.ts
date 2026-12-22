/** FR-BOOK-019: how much of a long review shows at first. */
export const SHOWN_CHARS = 200;
export const SHOWN_LINES = 5;
/** Hiding less than this is not worth a button. */
const WORTH = 40;

/** The beginning of a long text, up to the end of a word; null when the text shows in full. */
export function shorten(text: string): string | null {
  const lines = text.split('\n');
  const few = lines.slice(0, SHOWN_LINES).join('\n');
  const chars = Array.from(few);
  let start = few;
  if (chars.length > SHOWN_CHARS) {
    const cut = chars.slice(0, SHOWN_CHARS).join('');
    const space = cut.search(/\s\S*$/);
    // One endless word is cut where it is.
    start = space > SHOWN_CHARS / 2 ? cut.slice(0, space) : cut;
  }
  start = start.trimEnd();
  const hidden = Array.from(text).length - Array.from(start).length;
  return hidden > (lines.length > SHOWN_LINES ? 0 : WORTH) ? start : null;
}
