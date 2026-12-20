/**
 * FR-BOARD-008: milestones are worked out from the finished books, not stored, so a milestone
 * goes by itself when the finish that caused it is deleted or its ring changes. Each is named
 * by the book that caused it:
 * - "ring": the book that filled someone's first or third ring of a season (FR-SEASON-002:
 *   Berlin time, from 2027); the second and fourth are no milestone (owner's decision);
 * - "rings": the book that filled the fifth ring of a season.
 */
export const MILESTONES = ['ring', 'rings'] as const;
export type MilestoneKind = (typeof MILESTONES)[number];

/** The season of a finish, in SQL, as filledRings counts it. */
const SEASON = `GREATEST(2027, EXTRACT(YEAR FROM finished_at AT TIME ZONE 'Europe/Berlin')::int)`;

/**
 * Common table expressions `ring_milestones` (id, user_id, season, ring, finished_at, place: 1
 * or 3) and `rings_all` (id, user_id, season, finished_at) for the people in `users`, an SQL uuid[].
 */
function milestoneTables(users: string): string {
  return `
    season_finishes AS (
      SELECT id, user_id, ring, finished_at, ${SEASON} AS season FROM books
       WHERE status = 'finished' AND user_id = ANY(${users})
    ),
    ring_firsts AS (
      SELECT DISTINCT ON (user_id, season, ring) id, user_id, season, ring, finished_at
        FROM season_finishes ORDER BY user_id, season, ring, finished_at, id
    ),
    ring_milestones AS (
      SELECT id, user_id, season, ring, finished_at, place
        FROM (SELECT f.*, row_number() OVER (PARTITION BY user_id, season ORDER BY finished_at, id)::int AS place FROM ring_firsts f) placed
       WHERE place IN (1, 3)
    ),
    rings_all AS (
      SELECT DISTINCT ON (user_id, season) id, user_id, season, finished_at
        FROM (SELECT f.*, count(*) OVER (PARTITION BY user_id, season) AS rings FROM ring_firsts f) counted
       WHERE rings = 5
       ORDER BY user_id, season, finished_at DESC, id DESC
    )`;
}

/** The milestones of the people in the query's first parameter ($1, a uuid[]). */
export const MILESTONES_OF_PEOPLE = milestoneTables('$1::uuid[]');
/** The milestones of the owner of the book in the query's first parameter ($1). */
export const MILESTONES_OF_OWNER = milestoneTables('ARRAY(SELECT user_id FROM books WHERE id = $1)');
