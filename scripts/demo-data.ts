import { createPool } from '../src/server/core/db/pool.ts';
import { createUser } from '../src/server/modules/auth/index.ts';
import { addMembership, createGroup, createInvitation } from '../src/server/modules/groups/index.ts';

/**
 * Sample data for trying Activity on staging: made-up readers in a group of their own, with books
 * timed relative to now so that bundles (FR-BOARD-009), filters (FR-BOARD-010), milestones,
 * reactions and a comment with a mention show. Prints an invitation link to join the group.
 * `--remove` deletes the group and its made-up readers again: only members without any way to
 * sign in (no account, no passkey), so a real person who joined is never touched.
 *
 *   DEMO_DATA=staging DATABASE_URL=... node scripts/demo-data.ts [--remove] [https://staging.leseringe.de]
 *
 * On a server, run it through `npm run demo -- staging [--remove]`. Never meant for production.
 */
export const DEMO_GROUP = 'Demo (sample data)';

interface DemoBook {
  title: string;
  author: string;
  ring: 'europe' | 'asia' | 'africa' | 'oceania' | 'americas';
  country: string;
  /** Hours before now. */
  started: number;
  finished?: number;
  rating?: number;
  review?: string;
}

/** Newest first on Activity: Clara starts; Ben's 3 finishes (a bundle); Dan's 4 starts (a bundle); Ben's 3 starts (a bundle). */
const READERS: Record<string, DemoBook[]> = {
  'Ben (demo)': [
    { title: 'Kokoro', author: 'Natsume Sōseki', ring: 'asia', country: 'JP', started: 480, finished: 450, rating: 4 },
    { title: 'Pachinko', author: 'Min Jin Lee', ring: 'asia', country: 'KR', started: 400, finished: 40, rating: 5, review: 'Four generations, and not one page too many.' },
    { title: 'Norwegian Wood', author: 'Haruki Murakami', ring: 'asia', country: 'JP', started: 390, finished: 30, rating: 4 },
    { title: 'The God of Small Things', author: 'Arundhati Roy', ring: 'asia', country: 'IN', started: 380, finished: 20, rating: 5 },
  ],
  'Clara (demo)': [
    { title: 'Things Fall Apart', author: 'Chinua Achebe', ring: 'africa', country: 'NG', started: 250, finished: 150, rating: 4 },
    { title: 'Cien años de soledad', author: 'Gabriel García Márquez', ring: 'americas', country: 'CO', started: 10 },
  ],
  'Dan (demo)': [
    { title: 'Der Zauberberg', author: 'Thomas Mann', ring: 'europe', country: 'DE', started: 100 },
    { title: 'The Luminaries', author: 'Eleanor Catton', ring: 'oceania', country: 'NZ', started: 96 },
    { title: 'Americanah', author: 'Chimamanda Ngozi Adichie', ring: 'africa', country: 'NG', started: 90 },
    { title: 'Beloved', author: 'Toni Morrison', ring: 'americas', country: 'US', started: 85 },
  ],
  'Ada (demo)': [
    { title: 'Middlemarch', author: 'George Eliot', ring: 'europe', country: 'GB', started: 300, finished: 60, rating: 5 },
    { title: 'Ficciones', author: 'Jorge Luis Borges', ring: 'americas', country: 'AR', started: 200, finished: 120, rating: 3 },
  ],
};

// A second lock besides the staging-only command: the script ships in every release.
if (process.env['DEMO_DATA'] !== 'staging') {
  console.error('Sample data is for staging only: run it through npm run demo -- staging.');
  process.exit(1);
}
const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('Set DATABASE_URL to the database.');
  process.exit(1);
}
const args = process.argv.slice(2);
const remove = args.includes('--remove');
const base = args.find((a) => a !== '--remove');
if (base !== undefined && !/^https?:\/\/[a-z0-9.:-]+$/i.test(base)) {
  console.error('The base address must look like https://staging.leseringe.de.');
  process.exit(1);
}

const pool = createPool(url);
const at = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
try {
  const { rows: existing } = await pool.query<{ id: string }>('SELECT id FROM groups WHERE name = $1', [DEMO_GROUP]);
  if (remove) {
    // Only members who cannot sign in are made-up readers; anyone else keeps their account. The
    // group goes first, since a group may not lose its last admin; all or nothing.
    const groups = existing.map((g) => g.id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: madeUp } = await client.query<{ id: string }>(
        `SELECT DISTINCT u.id FROM users u JOIN memberships m ON m.user_id = u.id
          WHERE m.group_id = ANY($1::uuid[])
            AND NOT EXISTS (SELECT 1 FROM auth_accounts a WHERE a.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id)`,
        [groups],
      );
      await client.query('DELETE FROM groups WHERE id = ANY($1::uuid[])', [groups]);
      await client.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [madeUp.map((u) => u.id)]);
      await client.query('COMMIT');
      console.log(`Removed ${String(groups.length)} sample group(s) and ${String(madeUp.length)} made-up reader(s).`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } else {
    if (existing.length > 0) throw new Error(`"${DEMO_GROUP}" exists already. Remove it first with --remove.`);
    const people = new Map<string, string>();
    for (const name of Object.keys(READERS)) people.set(name, (await createUser(pool, { displayName: name })).id);
    const [first, ...others] = [...people.values()];
    if (!first) throw new Error('No readers.');
    const { group } = await createGroup(pool, { name: DEMO_GROUP, creatorId: first, visibility: 'private' });
    for (const id of others) await addMembership(pool, { groupId: group.id, userId: id, joinedVia: 'link' });

    const books = new Map<string, string>();
    for (const [name, list] of Object.entries(READERS)) {
      for (const book of list) {
        const { rows } = await pool.query<{ id: string }>(
          `INSERT INTO books (user_id, title, author, ring, country, status, started_at, finished_at, rating, review)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [people.get(name), book.title, book.author, book.ring, book.country, book.finished === undefined ? 'started' : 'finished', at(book.started), book.finished === undefined ? null : at(book.finished), book.rating ?? null, book.review ?? null],
        );
        books.set(book.title, rows[0]?.id ?? '');
      }
    }
    // Reactions and a comment on single entries inside Ben's bundle: they stay with their entry.
    const react = (title: string, kind: string, who: string, emoji: string) =>
      pool.query('INSERT INTO reactions (book_id, kind, user_id, emoji) VALUES ($1, $2, $3, $4)', [books.get(title), kind, people.get(who), emoji]);
    await react('Pachinko', 'finished', 'Clara (demo)', '❤️');
    await react('Pachinko', 'finished', 'Ada (demo)', '👏');
    await react('The God of Small Things', 'finished', 'Dan (demo)', '🔥');
    await react('Cien años de soledad', 'started', 'Ben (demo)', '📚');
    const ben = people.get('Ben (demo)') ?? '';
    const { rows: made } = await pool.query<{ id: string }>(
      `INSERT INTO comments (book_id, kind, user_id, body, created_at) VALUES ($1, 'finished', $2, $3, $4) RETURNING id`,
      [books.get('Pachinko'), people.get('Clara (demo)'), `<@${ben}> this is on my list now!`, at(35)],
    );
    await pool.query('INSERT INTO comment_mentions (comment_id, user_id) VALUES ($1, $2)', [made[0]?.id, ben]);

    const { token, expiresAt } = await createInvitation(pool, { groupId: group.id, createdBy: first, days: 7 });
    // NFR-SEC-022: the token goes after "#", so it is never sent to the server in an address.
    console.log(base ? `${base}/join#${token}` : token);
    console.error(`Join "${DEMO_GROUP}" with it until ${expiresAt.toISOString()}.`);
  }
} finally {
  await pool.end();
}
