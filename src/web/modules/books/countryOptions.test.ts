import { describe, expect, it } from 'vitest';
import { countryOptions } from './AddScreen.tsx';

describe('FR-MAP-005: the countries of a ring, in the reader\'s language', () => {
  it('names and sorts them for the language', () => {
    expect(countryOptions(['DE', 'AT', 'CH'], 'de').map((c) => c.name)).toEqual(['Deutschland', 'Österreich', 'Schweiz']);
    expect(countryOptions(['DE', 'AT', 'CH'], 'en').map((c) => c.code)).toEqual(['AT', 'DE', 'CH']);
  });
});
