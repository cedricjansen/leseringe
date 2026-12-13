import { describe, expect, it } from 'vitest';
import { currentSeason, FIRST_SEASON, seasonOf, seasonsUntil } from './seasons.ts';

describe('FR-SEASON-001, FR-SEASON-002: yearly seasons from 2027, in Berlin time', () => {
  it('counts a book for the year it was finished in Berlin', () => {
    expect(seasonOf(new Date('2027-06-01T12:00:00Z'))).toBe(2027);
    // 31 December 23:30 UTC is already New Year in Berlin.
    expect(seasonOf(new Date('2027-12-31T23:30:00Z'))).toBe(2028);
    expect(seasonOf(new Date('2027-12-31T22:59:59Z'))).toBe(2027);
    expect(seasonOf(new Date('2028-07-01T00:00:00Z'))).toBe(2028);
  });

  it('counts books finished before 2027 for the first season', () => {
    expect(FIRST_SEASON).toBe(2027);
    expect(seasonOf(new Date('2026-12-13T10:00:00Z'))).toBe(2027);
  });

  it('starts a new season by itself, keeping the earlier ones', () => {
    expect(currentSeason(new Date('2026-12-13T10:00:00Z'))).toBe(2027);
    expect(seasonsUntil(new Date('2026-12-13T10:00:00Z'))).toEqual([2027]);
    expect(seasonsUntil(new Date('2029-03-01T10:00:00Z'))).toEqual([2029, 2028, 2027]);
  });
});
