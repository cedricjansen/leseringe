import { describe, expect, it } from 'vitest';
import { isEmoji } from './emoji.ts';

describe('FR-BOARD-005: any single emoji is a reaction; text or two emojis are not', () => {
  it.each(['👏', '❤️', '❤', '👍🏽', '👩‍💻', '👨‍👩‍👧‍👦', '🇩🇪', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '1️⃣', '#️⃣', '🏳️‍🌈', '📚'])('accepts %s', (value) => {
    expect(isEmoji(value)).toBe(true);
  });
  it.each(['', 'a', 'hi', '1', '#', '👏👏', '👏 ', ' 👏', '👏a', 'a👏', '🇩🇪🇫🇷', '‍', '️', '<b>', '👏'.repeat(20)])('refuses %j', (value) => {
    expect(isEmoji(value)).toBe(false);
  });
});
