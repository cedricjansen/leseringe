// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalog } from './catalog.ts';
import { COMMON_REACTIONS, EmojiPicker, type PickerEmoji } from './EmojiPicker.tsx';
import { createI18n, I18nContext } from './i18n.ts';

const LIST: PickerEmoji[] = [
  { unicode: '😂', label: 'face with tears of joy', tags: ['laugh', 'lol'], group: 0, order: 2 },
  { unicode: '😍', label: 'smiling face with heart-eyes', tags: ['love'], group: 0, order: 1 },
  { unicode: '❤️', label: 'red heart', tags: ['love'], group: 8, order: 3 },
  { unicode: '🏻', label: 'light skin tone', group: 2, order: 4 },
  { unicode: '🇦', label: 'regional indicator A' },
];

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
    // Seven, so they fit on one line.
    expect(COMMON_REACTIONS).toHaveLength(7);
    const smileys = await screen.findByRole('region', { name: 'Smileys' });
    // Skin tones alone and loose letters are not offered.
    expect(screen.queryByRole('button', { name: 'light skin tone' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'regional indicator A' })).toBeNull();
    fireEvent.click(within(smileys).getByRole('button', { name: 'face with tears of joy' }));
    expect(pick).toHaveBeenCalledWith('😂');
    // No field at all, so no keyboard comes up.
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('searchbox')).toHaveLength(0);
    expect(document.activeElement).toBe(document.body);
  });

  it('offers a button per group, the first one marked as in view', async () => {
    open();
    await screen.findByRole('region', { name: 'Symbols' });
    const groups = screen.getByRole('group', { name: 'Emoji groups' });
    expect(within(groups).getAllByRole('button').map((b) => b.textContent)).toEqual(['Smileys', 'Symbols']);
    expect(within(groups).getByRole('button', { name: 'Smileys' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the common reactions when the list cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    open();
    expect(await screen.findByText(/Couldn’t load/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Common reactions' }).querySelectorAll('button')).toHaveLength(COMMON_REACTIONS.length);
  });
});
