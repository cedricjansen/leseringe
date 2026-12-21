import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../tests/db.ts';
import { createUser } from '../src/server/modules/auth/index.ts';
import { addMembership } from '../src/server/modules/groups/index.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  database = await testDatabase();
});
afterAll(async () => {
  await database.drop();
});

const run = (...args: string[]) =>
  execFileSync(process.execPath, [resolve(import.meta.dirname, 'demo-data.ts'), ...args], { env: { ...process.env, DEMO_DATA: 'staging', DATABASE_URL: database.url }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe('Sample data on staging (owner\'s request, 21 December 2026), for FR-BOARD-009 and FR-BOARD-010', () => {
  it('runs only when the staging command allows it', () => {
    expect(() =>
      execFileSync(process.execPath, [resolve(import.meta.dirname, 'demo-data.ts')], { env: { ...process.env, DATABASE_URL: database.url, DEMO_DATA: '' }, stdio: 'pipe' }),
    ).toThrow(/staging only/);
  });

  it('makes a group whose Activity shows bundles, and prints a link to join it', async () => {
    const link = run('https://staging.leseringe.de').trim();
    expect(link).toMatch(/^https:\/\/staging\.leseringe\.de\/join#\S+$/);
    const { rows: members } = await database.pool.query<{ user_id: string }>(`SELECT m.user_id FROM memberships m JOIN groups g ON g.id = m.group_id WHERE g.name = 'Demo (sample data)'`);
    expect(members).toHaveLength(4);
    // The newest entries: Clara's start, then Ben's 3 finishes in a row (a bundle), within 7 days.
    const { rows: newest } = await database.pool.query<{ who: string; kind: string; hours: number }>(
      `SELECT u.display_name AS who, e.kind, round(extract(epoch FROM now() - e.at) / 3600)::int AS hours
         FROM (SELECT user_id, 'started' AS kind, started_at AS at FROM books UNION ALL
               SELECT user_id, 'finished', finished_at FROM books WHERE finished_at IS NOT NULL) e
         JOIN users u ON u.id = e.user_id ORDER BY e.at DESC LIMIT 4`,
    );
    expect(newest.map((e) => `${e.who}:${e.kind}`)).toEqual(['Clara (demo):started', 'Ben (demo):finished', 'Ben (demo):finished', 'Ben (demo):finished']);
    expect((newest[3]?.hours ?? 999) - (newest[1]?.hours ?? 0)).toBeLessThanOrEqual(7 * 24);
    // Run twice, it refuses rather than making a second group.
    expect(() => run()).toThrow();
  });

  it('removes only the made-up readers: someone who can sign in keeps their account', async () => {
    const real = await createUser(database.pool, { displayName: 'Owner' });
    await database.pool.query(`INSERT INTO auth_accounts (user_id, account_id, provider_id) VALUES ($1, $2, 'credential')`, [real.id, real.id]);
    const { rows } = await database.pool.query<{ id: string }>(`SELECT id FROM groups WHERE name = 'Demo (sample data)'`);
    await addMembership(database.pool, { groupId: rows[0]?.id ?? '', userId: real.id, joinedVia: 'link' });
    expect(run('--remove')).toContain('4 made-up reader(s)');
    const left = await database.pool.query(`SELECT display_name FROM users WHERE display_name LIKE '%(demo)' OR id = $1`, [real.id]);
    expect(left.rows).toEqual([{ display_name: 'Owner' }]);
    expect((await database.pool.query(`SELECT 1 FROM groups WHERE name = 'Demo (sample data)'`)).rowCount).toBe(0);
  });
});
