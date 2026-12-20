// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalog } from './catalog.ts';
import { COMMON_REACTIONS, EmojiPicker, searchEmojis, type PickerEmoji } from './EmojiPicker.tsx';
import { createI18n, I18nContext } from './i18n.ts';

const LIST: PickerEmoji[] = [
  { unicode: '😂', label: 'face with tears of joy', tags: ['laugh', 'lol'], group: 0, order: 2 },
  { unicode: '😍', label: 'smiling face with heart-eyes', tags: ['love'], group: 0, order: 1 },
  { unicode: '❤️', label: 'red heart', tags: ['love'], group: 8, order: 3 },
  { unicode: '🏻', label: 'light skin tone', group: 2, order: 4 },
  { unicode: '🇦', label: 'regional indicator A' },
];

describe('FR-BOARD-006: searching emojis by name', () => {
  it('finds by name and search words, every word typed, in any case', () => {
    expect(searchEmojis(LIST, 'heart').map((e) => e.unicode)).toEqual(['😍', '❤️']);
    expect(searchEmojis(LIST, 'LAUGH').map((e) => e.unicode)).toEqual(['😂']);
    expect(searchEmojis(LIST, 'red love').map((e) => e.unicode)).toEqual(['❤️']);
    expect(searchEmojis(LIST, '  ')).toEqual([]);
  });
});

describe('FR-BOARD-006: the emoji picker', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(LIST))));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function open() {
    const pick = vi.fn();
    render(
      <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
        <EmojiPicker onPick={pick} onClose={() => undefined} />
      </I18nContext.Provider>,
    );
    return pick;
  }

  it('offers the common reactions, then every emoji by group, named for screen readers; no text field takes an emoji', async () => {
    const pick = open();
    const common = screen.getByRole('group', { name: 'Common reactions' });
    expect(common.querySelectorAll('button')).toHaveLength(COMMON_REACTIONS.length);
    const smileys = await screen.findByRole('region', { name: 'Smileys' });
    // Skin tones alone and loose letters are not offered.
    expect(screen.queryByRole('button', { name: 'light skin tone' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'regional indicator A' })).toBeNull();
    fireEvent.click(within(smileys).getByRole('button', { name: 'face with tears of joy' }));
    expect(pick).toHaveBeenCalledWith('😂');
    // The only field searches; it is not focused on opening, so no keyboard comes up.
    expect(screen.getAllByRole('searchbox')).toHaveLength(1);
    expect(document.activeElement).toBe(document.body);
  });

  it('shows only matches while searching, and says when nothing matches', async () => {
    const pick = open();
    await screen.findByRole('region', { name: 'Smileys' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search emoji' }), { target: { value: 'heart' } });
    expect(screen.queryByRole('region', { name: 'Smileys' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Search results' })).getByRole('button', { name: 'red heart' }));
    expect(pick).toHaveBeenCalledWith('❤️');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search emoji' }), { target: { value: 'zebra' } });
    expect(screen.getByText('No emoji found.')).toBeTruthy();
  });

  it('keeps the common reactions when the list cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    open();
    expect(await screen.findByText(/did not load/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Common reactions' }).querySelectorAll('button')).toHaveLength(COMMON_REACTIONS.length);
  });
});
