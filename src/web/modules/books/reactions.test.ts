import { describe, expect, it } from 'vitest';
import { isEmoji } from './emoji.ts';
import { withReaction, type Reaction } from './Reactions.tsx';

const me = { id: 'me', displayName: 'Me' };
const ben = { id: 'ben', displayName: 'Ben' };
const clap: Reaction = { emoji: '👏', count: 1, mine: false, people: [ben] };

describe('FR-BOARD-002: tapping a reaction adds it; tapping one\'s own removes it', () => {
  it('adds the viewer to a used emoji, and takes them out again', () => {
    const added = withReaction([clap], '👏', me, true);
    expect(added).toEqual([{ emoji: '👏', count: 2, mine: true, people: [ben, me] }]);
    expect(withReaction(added, '👏', me, false)).toEqual([clap]);
  });
  it('adds a new emoji at the end, and drops an emoji nobody uses any more', () => {
    const added = withReaction([clap], '🔥', me, true);
    expect(added.map((r) => r.emoji)).toEqual(['👏', '🔥']);
    expect(withReaction(added, '🔥', me, false)).toEqual([clap]);
  });
  it('changes nothing when adding twice or removing what is not one\'s own', () => {
    const mine = withReaction([], '👏', me, true);
    expect(withReaction(mine, '👏', me, true)).toEqual(mine);
    expect(withReaction([clap], '👏', me, false)).toEqual([clap]);
  });
});

describe('FR-BOARD-005: the app checks for a single emoji like the server does', () => {
  it('accepts one emoji and refuses text or two', () => {
    expect(['👏', '🇩🇪', '👩‍💻', '1️⃣'].every(isEmoji)).toBe(true);
    expect(['', 'ok', '👏👏', '👏!'].some(isEmoji)).toBe(false);
  });
});
