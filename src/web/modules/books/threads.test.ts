import { describe, expect, it } from 'vitest';
import { threaded } from './threads.ts';

const c = (id: string, minute: number, under: string | null = null) => ({ id, under, createdAt: new Date(Date.UTC(2026, 11, 22, 10, minute)).toISOString() });
const ids = (items: ReturnType<typeof threaded>) => items.map((i) => `${i.reply ? '>' : ''}${i.comment.id}${i.more ? '|' : ''}`);

describe('FR-COMMENT-009: replies stand under the comment they answer', () => {
  it('orders threads by their first comment and replies by time, replies to replies in the same thread', () => {
    expect(ids(threaded([c('d', 4, 'c'), c('b', 2), c('a', 1), c('c', 3, 'a'), c('e', 5, 'b')]))).toEqual(['a|', '>c|', '>d', 'b|', '>e']);
  });
  it('FR-COMMENT-007: the newest comments only; a reply stays a reply without its comment', () => {
    expect(ids(threaded([c('a', 1), c('b', 2), c('c', 3, 'a')], 2))).toEqual(['>c', 'b']);
  });
  it('a comment answering one that is not shown to the viewer starts its own thread', () => {
    expect(ids(threaded([c('b', 2), c('a', 1)]))).toEqual(['a', 'b']);
  });
});
