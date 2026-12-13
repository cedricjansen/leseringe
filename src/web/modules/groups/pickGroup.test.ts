import { describe, expect, it } from 'vitest';
import { pickGroup, resolveChoice } from './GroupScreen.tsx';

const group = (id: string) => ({ id, name: id, visibility: 'private' as const, role: 'member', memberCount: 1 });

describe('FR-GROUP-004: the chosen group is remembered', () => {
  it('keeps the remembered group while the user is in it, else takes the first', () => {
    const groups = [group('a'), group('b')];
    expect(pickGroup(groups, 'b')).toBe('b');
    expect(pickGroup(groups, 'gone')).toBe('a');
    expect(pickGroup(groups, null)).toBe('a');
    expect(pickGroup([], 'b')).toBeNull();
  });
});

describe('FR-GROUP-004: the board and map show one group or all, as chosen', () => {
  it('keeps "all" with more than one group; one group otherwise', () => {
    const two = [group('a'), group('b')];
    expect(resolveChoice(two, 'all', true)).toBe('all');
    expect(resolveChoice(two, 'b', true)).toBe('b');
    expect(resolveChoice(two, null, true)).toBe('a');
    expect(resolveChoice([group('a')], 'all', true)).toBe('a');
    // The Group tab has no "all".
    expect(resolveChoice(two, 'all', false)).toBe('a');
  });

  it('shows one\'s own books on the board without any group', () => {
    expect(resolveChoice([], 'x', true)).toBe('all');
    expect(resolveChoice([], 'x', false)).toBeNull();
  });
});
