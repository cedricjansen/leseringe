import { ssh, sh } from './ssh.ts';
import { loadTarget } from './targets.ts';

/**
 * FR-RBAC-003: prints a one-use invitation link that makes its user app admin, created on the
 * server in the target's database. Nothing is stored on this PC.
 *
 *   npm run invite:admin -- <production|staging>
 */
try {
  const target = loadTarget(process.argv[2] ?? '');
  const release = `~/${target.base}/current`;
  const database = `postgres://$(whoami)@localhost:5432/${target.database}`;
  const link = ssh(target, `cd ${release} && DATABASE_URL="${database}" node scripts/invite-admin.ts ${sh(`https://${target.domain}`)}`, { capture: true }).trim();
  console.log(`\nInvitation for the first admin of ${target.name} (sign up with it; works once, for 7 days):\n\n  ${link}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error('Usage: npm run invite:admin -- <production|staging>');
  process.exit(1);
}
