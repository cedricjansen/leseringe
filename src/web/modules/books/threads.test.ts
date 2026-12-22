import { describe, expect, it } from 'vitest';
import { MAX_DEPTH, threaded } from './threads.ts';

const c = (id: string, minute: number, under: string | null = null) => ({ id, under, createdAt: new Date(Date.UTC(2026, 11, 22, 10, minute)).toISOString() });
const drawn = (items: ReturnType<typeof threaded>) => items.map((i) => `${'  '.repeat(i.depth)}${i.arrow === 'in' ? '>' : i.arrow === 'down' ? 'v' : ''}${i.comment.id}${i.passing.length > 0 ? ` |${i.passing.join(',')}` : ''}`);

describe('FR-COMMENT-009: replies stand under the comment they answer', () => {
  it('follows each comment with its replies, one step further in than what they answer', () => {
    expect(drawn(threaded([c('d', 4, 'c'), c('b', 2), c('a', 1), c('c', 3, 'a'), c('e', 5, 'b')]))).toEqual(['a', '  >c', '    >d', 'b', '  >e']);
  });
  it('a line passes replies to replies on its way to a later reply', () => {
    expect(drawn(threaded([c('a', 1), c('b', 2, 'a'), c('c', 3, 'b'), c('d', 4, 'a')]))).toEqual(['a', '  >b |0', '    >c |0', '  >d']);
  });
  it('stops going in at the last step; a first reply there follows straight below', () => {
    const items = threaded([c('0', 0), ...[1, 2, 3, 4, 5].map((n) => c(String(n), n, String(n - 1))), c('6', 6, '4')]);
    expect(items.map((i) => i.depth)).toEqual([0, 1, 2, MAX_DEPTH, MAX_DEPTH, MAX_DEPTH, MAX_DEPTH]);
    expect(items.map((i) => i.arrow)).toEqual([null, 'in', 'in', 'down', 'down', 'down', null]);
  });
  it('FR-COMMENT-007: the newest comments only; a reply stays a reply without its comment', () => {
    expect(drawn(threaded([c('a', 1), c('b', 2), c('c', 3, 'a')], 2))).toEqual(['b', '  >c']);
  });
});
