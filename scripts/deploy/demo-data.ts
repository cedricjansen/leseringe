import { ssh, sh } from './ssh.ts';
import { loadTarget } from './targets.ts';

/**
 * Puts sample data on staging (scripts/demo-data.ts), or removes it with --remove, and prints
 * the link to join the sample group. Refuses production: made-up people never go there.
 *
 *   npm run demo -- staging [--remove]
 */
try {
  const name = process.argv[2] ?? '';
  if (name !== 'staging') throw new Error('Sample data is for staging only.');
  const remove = process.argv.includes('--remove');
  const target = loadTarget(name);
  const release = `~/${target.base}/current`;
  const database = `postgres://$(whoami)@localhost:5432/${target.database}`;
  const output = ssh(target, `cd ${release} && DEMO_DATA=staging DATABASE_URL="${database}" node scripts/demo-data.ts ${remove ? '--remove' : sh(`https://${target.domain}`)}`, { capture: true }).trim();
  console.log(remove ? `\n${output}\n` : `\nSample data is on ${target.name}. Join the sample group with your account (works for 7 days):\n\n  ${output}\n\nRemove it again with: npm run demo -- staging --remove\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error('Usage: npm run demo -- staging [--remove]');
  process.exit(1);
}
