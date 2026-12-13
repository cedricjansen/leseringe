import { createPool } from '../src/server/core/db/pool.ts';
import { createInvitation } from '../src/server/modules/groups/index.ts';

/**
 * FR-RBAC-003: creates the first admin's invitation: one use, 7 days, no group. Whoever signs up
 * with it becomes app admin. Prints only the link (or the token, without a base address).
 *
 *   DATABASE_URL=... node scripts/invite-admin.ts [https://leseringe.de]
 *
 * On a server, run it through `npm run invite:admin -- <target>`.
 */
const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('Set DATABASE_URL to the database.');
  process.exit(1);
}
const base = process.argv[2];
if (base !== undefined && !/^https?:\/\/[a-z0-9.:-]+$/i.test(base)) {
  console.error('The base address must look like https://leseringe.de.');
  process.exit(1);
}
const pool = createPool(url);
try {
  const { token, expiresAt } = await createInvitation(pool, { grantsAppAdmin: true, maxUses: 1 });
  // NFR-SEC-022: the token goes after "#", so it is never sent to the server in an address.
  console.log(base ? `${base}/join#${token}` : token);
  console.error(`Works once, until ${expiresAt.toISOString()}.`);
} finally {
  await pool.end();
}
