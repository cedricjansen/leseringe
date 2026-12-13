/**
 * Seasons (FR-SEASON-001, FR-SEASON-002): a book counts for the calendar year in which it was
 * finished, in Berlin time. The challenge starts with 2027; books finished earlier count for
 * 2027 (the owner's decision of 13 December 2026). A new year starts a new season by itself.
 */
export const FIRST_SEASON = 2027;
export const SEASON_TIME_ZONE = 'Europe/Berlin';

const yearIn = new Intl.DateTimeFormat('en', { timeZone: SEASON_TIME_ZONE, year: 'numeric' });

/** The season a book finished at this moment counts for. */
export function seasonOf(finishedAt: Date): number {
  return Math.max(FIRST_SEASON, Number(yearIn.format(finishedAt)));
}

/** The season running now. */
export const currentSeason = (now: Date = new Date()): number => seasonOf(now);

/** Every season so far, newest first. */
export function seasonsUntil(now: Date = new Date()): number[] {
  const seasons: number[] = [];
  for (let season = currentSeason(now); season >= FIRST_SEASON; season--) seasons.push(season);
  return seasons;
}
