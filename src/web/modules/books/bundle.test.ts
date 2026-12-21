import { describe, expect, it } from 'vitest';
import { bundled, type Item } from './bundle.ts';

interface E {
  id: string;
  kind: string;
  at: string;
  user: { id: string };
}
const e = (id: string, user: string, kind: string, day: number): E => ({ id, kind, at: new Date(Date.UTC(2027, 2, day, 12)).toISOString(), user: { id: user } });
const shape = (items: Item<E>[]) => items.map((item) => ('event' in item ? item.event.id : `[${item.events.map((x) => x.id).join(',')}]`));

describe('FR-BOARD-009: entries of one kind by one person in a row become a bundle', () => {
  it('bundles 3 or more directly following entries of the same kind by the same person', () => {
    const items = bundled([e('a', 'ben', 'finished', 10), e('b', 'ben', 'finished', 9), e('c', 'ben', 'finished', 8), e('d', 'ada', 'finished', 7)], null);
    expect(shape(items)).toEqual(['[a,b,c]', 'd']);
    expect(items[0]).toMatchObject({ id: 'a', kind: 'finished' });
  });

  it('leaves two in a row, and runs broken by another person or kind, as single entries', () => {
    expect(shape(bundled([e('a', 'ben', 'started', 10), e('b', 'ben', 'started', 9)], null))).toEqual(['a', 'b']);
    expect(shape(bundled([e('a', 'ben', 'started', 10), e('b', 'ada', 'started', 9), e('c', 'ben', 'started', 8), e('d', 'ben', 'started', 7)], null))).toEqual(['a', 'b', 'c', 'd']);
    expect(shape(bundled([e('a', 'ben', 'started', 10), e('b', 'ben', 'finished', 9), e('c', 'ben', 'started', 8)], null))).toEqual(['a', 'b', 'c']);
  });

  it('bundles only entries within 7 days of the bundle\'s newest', () => {
    const items = bundled([e('a', 'ben', 'started', 20), e('b', 'ben', 'started', 16), e('c', 'ben', 'started', 13), e('d', 'ben', 'started', 12), e('e', 'ben', 'started', 11), e('f', 'ben', 'started', 10)], null);
    expect(shape(items)).toEqual(['[a,b,c]', '[d,e,f]']);
  });

  it('never bundles milestones', () => {
    expect(shape(bundled([e('a', 'ben', 'ring', 10), e('b', 'ben', 'ring', 9), e('c', 'ben', 'ring', 8)], null))).toEqual(['a', 'b', 'c']);
  });

  it('keeps the "new" divider (FR-BOARD-007) outside any bundle', () => {
    const run = [e('a', 'ben', 'finished', 10), e('b', 'ben', 'finished', 9), e('c', 'ben', 'finished', 8), e('d', 'ben', 'finished', 7), e('f', 'ben', 'finished', 6), e('g', 'ben', 'finished', 5)];
    expect(shape(bundled(run, 'd'))).toEqual(['[a,b,c]', '[d,f,g]']);
    expect(shape(bundled(run, 'b'))).toEqual(['a', '[b,c,d,f,g]']);
    expect(shape(bundled(run, 'a'))).toEqual(['[a,b,c,d,f,g]']);
  });
});
