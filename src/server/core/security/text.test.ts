import { describe, expect, it } from 'vitest';
import { characterCount, cleanText, LIMITS, text } from './text.ts';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

describe('NFR-SEC-003: text is stripped of control and text-direction characters', () => {
  it('removes control characters', () => {
    expect(cleanText(`a${cp(0)}b${cp(7)}c${cp(0x1b)}[31md${cp(0x7f)}${cp(0x85)}`)).toBe('abc[31md');
  });

  it('removes text-direction and invisible characters', () => {
    const tricks = [0x202e, 0x202a, 0x2066, 0x2069, 0x200e, 0x200f, 0x061c, 0x200b, 0xfeff].map((c) => cp(c)).join('');
    expect(cleanText(`${tricks}evil${cp(0x202e)}txt.exe`)).toBe('eviltxt.exe');
  });

  it('turns line breaks into spaces in one-line text and keeps them in multi-line text', () => {
    expect(cleanText('a\nb\r\nc\td')).toBe('a b c d');
    expect(cleanText('a\r\nb\n\n\n\nc\u{2028}d', { multiline: true })).toBe('a\nb\n\nc d');
  });

  it('trims, normalises and keeps letters and emojis', () => {
    expect(cleanText('  Cafe\u{0301} 📚  ')).toBe('Café 📚');
  });
});

describe('NFR-SEC-004: length limits after cleaning', () => {
  it('has the limits of the requirements', () => {
    expect(LIMITS).toMatchObject({ title: 200, author: 100, review: 500, groupName: 40 });
  });

  it('accepts exactly the limit, counted in characters, and refuses one more', () => {
    const name = text(LIMITS.groupName);
    expect(name.parse('📚'.repeat(40))).toHaveLength(80);
    expect(characterCount(name.parse('📚'.repeat(40)))).toBe(40);
    expect(name.safeParse('📚'.repeat(41)).success).toBe(false);
  });

  it('refuses text that is empty after cleaning', () => {
    expect(text(40).safeParse(`  ${cp(0x202e)}  `).success).toBe(false);
  });

  it('counts the cleaned text, not the raw input', () => {
    expect(text(5).parse(`  abc${cp(0x200b, 0x200b, 0x200b)}  `)).toBe('abc');
  });

  it('refuses far oversized input before cleaning it', () => {
    expect(text(10).safeParse(' '.repeat(100)).success).toBe(false);
  });
});
