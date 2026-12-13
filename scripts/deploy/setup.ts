import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeUnit } from './server.ts';
import { ssh, sh } from './ssh.ts';
import { loadTarget, root } from './targets.ts';

/**
 * One-time, repeatable set-up of a target on the server (NFR-DEP-001, NFR-DEP-006): folders,
 * database, domain, web backend and service. Safe to run again.
 * Usage: npm run deploy:setup -- staging|production
 */
try {
  const target = loadTarget(process.argv[2] ?? '');
  const node = readFileSync(join(root, '.node-version'), 'utf8').trim();
  console.log(`Setting up ${target.name} on ${target.host}`);
  ssh(
    target,
    [
      'set -eu',
      'umask 077',
      `mkdir -p ~/${target.base}/releases ~/${target.base}/dumps ~/${target.base}/incoming ~/${target.credentials}`,
      `chmod 700 ~/olympic-reading ~/${target.base} ~/.config/olympic-reading ~/${target.credentials}`,
      `actual=$(node --version); if [ "$actual" != ${sh(`v${node}`)} ]; then echo "Warning: the server runs Node.js $actual, the project pins v${node}."; fi`,
      // Exact matches: "leseringe.de" must not match "staging.leseringe.de", nor "jansence" "jansence_staging".
      `if ! uberspace tool postgresql database list | awk '{print $1}' | grep -qxF ${sh(target.database)}; then uberspace tool postgresql database add ${sh(target.database)}; fi`,
      // NFR-SEC-014: each nightly backup is restored here as a test, then emptied again.
      `if ! uberspace tool postgresql database list | awk '{print $1}' | grep -qxF ${sh(target.restoreDatabase)}; then uberspace tool postgresql database add ${sh(target.restoreDatabase)}; fi`,
      `if ! uberspace web domain list | awk '{print $1}' | grep -qxF ${sh(target.domain)}; then uberspace web domain add ${sh(target.domain)} --wait; fi`,
      `uberspace web backend add ${sh(`${target.domain}/`)} port ${String(target.port)} --force --wait`,
    ].join('\n'),
  );
  writeUnit(target);
  console.log(`${target.name} is set up. Deploy with: npm run ${target.name === 'production' ? 'deploy' : 'deploy:staging'}`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
