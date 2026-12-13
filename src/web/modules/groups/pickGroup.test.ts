import { describe, expect, it } from 'vitest';
import { pickGroup } from './GroupScreen.tsx';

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
