import { describe, expect, it } from 'vitest';
import { bodyParts, decodeMentions, encodeMentions, mentionQuery, suggest } from './mentions.ts';

const ann = { id: '11111111-1111-4111-8111-111111111111', displayName: 'Ann' };
const anna = { id: '22222222-2222-4222-8222-222222222222', displayName: 'Anna Berg' };

describe('FR-COMMENT-008: mentions in a comment\'s text', () => {
  it('chosen names become IDs, the longer name first; unchosen "@Ann" stays text', () => {
    expect(encodeMentions('@Anna Berg and @Ann!', [ann, anna])).toBe(`<@${anna.id}> and <@${ann.id}>!`);
    expect(encodeMentions('@Ann hi', [])).toBe('@Ann hi');
  });

  it('back to names for editing, keeping what is not known', () => {
    const other = '<@33333333-3333-4333-8333-333333333333>';
    expect(decodeMentions(`hi <@${ann.id}> ${other}`, [ann])).toEqual({ text: `hi @Ann ${other}`, chosen: [ann] });
  });

  it('pieces for showing: known people, someone else, text', () => {
    expect(bodyParts(`a <@${ann.id}> b <@${anna.id}>`, [ann])).toEqual([{ text: 'a ' }, { person: ann }, { text: ' b ' }, { someone: true }]);
  });

  it('what is being typed after @, only at a word\'s start', () => {
    expect(mentionQuery('Hey @An')).toEqual({ start: 4, query: 'An' });
    expect(mentionQuery('@')).toEqual({ start: 0, query: '' });
    expect(mentionQuery('mail@an')).toBeNull();
    expect(mentionQuery('@Ann done ')).toBeNull();
  });

  it('suggestions by any word of the name', () => {
    expect(suggest([ann, anna], 'ber')).toEqual([anna]);
    expect(suggest([ann, anna], 'an')).toEqual([ann, anna]);
  });
});
