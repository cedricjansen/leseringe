import { describe, expect, it } from 'vitest';
import { firstNew } from './seen.ts';

const entry = (id: string, at: string, user: string) => ({ id, at, user: { id: user } });

describe('FR-BOARD-007: where "New since your last visit" goes', () => {
  const events = [entry('mine', '2026-12-20T12:00:00Z', 'me'), entry('ben2', '2026-12-20T11:00:00Z', 'ben'), entry('ben1', '2026-12-19T09:00:00Z', 'ben')];
  it('above the newest entry by someone else since the last visit; one\'s own never count', () => {
    expect(firstNew(events, '2026-12-20T10:00:00Z', 'me')).toBe('ben2');
    expect(firstNew(events, '2026-12-20T11:30:00Z', 'me')).toBeNull();
  });
  it('not on the first visit ever', () => {
    expect(firstNew(events, null, 'me')).toBeNull();
  });
});
