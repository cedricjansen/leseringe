import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildPackage } from './package.ts';
import { resolveProductionRelease, resolveStagingRef } from './refs.ts';
import { scp, ssh, sh } from './ssh.ts';
import { loadTarget, root } from './targets.ts';

/**
 * Deploys by hand (NFR-DEP-001); nothing deploys by itself.
 *   npm run deploy [-- vx.y.z-hash]          production: latest release or a named earlier one
 *   npm run deploy:staging [-- branch|commit] staging: the checked-out commit or a named one
 */
const [targetName, requested] = process.argv.slice(2);
try {
  const target = loadTarget(targetName ?? '');
  const deployable = target.name === 'production' ? resolveProductionRelease(root, requested) : resolveStagingRef(root, requested);
  console.log(`Deploying ${deployable.label} (${deployable.version}) to ${target.name}`);

  const pkg = buildPackage(root, deployable);
  const incoming = `${target.base}/incoming/${deployable.version}.tgz`;
  try {
    scp(target, pkg, incoming);
  } finally {
    rmSync(dirname(pkg), { recursive: true, force: true });
  }

  const release = `$HOME/${target.base}/releases/${deployable.version}`;
  ssh(
    target,
    [
      'set -eu',
      'umask 077',
      `test -f ~/.config/systemd/user/${target.service}.service || { echo "Run npm run deploy:setup -- ${target.name} first."; exit 1; }`,
      `rel=${release}`,
      // Uberspace updates Node.js patch versions by itself: warn, so the pin follows (see README).
      `pinned=$(cat "$rel/.node-version" 2>/dev/null || echo ${sh(readFileSync(join(root, '.node-version'), 'utf8').trim())})`,
      'actual=$(node --version | sed "s/^v//")',
      'if [ "$actual" != "$pinned" ]; then echo "Warning: the server runs Node.js $actual, the project pins $pinned. Update .node-version and engines."; fi',
      'if [ ! -f "$rel/.complete" ]; then',
      '  rm -rf "$rel"; mkdir -p "$rel"',
      `  tar -xzmf ~/${sh(incoming)} -C "$rel"`,
      '  (cd "$rel" && npm ci --omit=dev --ignore-scripts --engine-strict=false --no-audit --no-fund --update-notifier=false --loglevel=error)',
      '  touch "$rel/.complete"',
      'fi',
      `rm -f ~/${sh(incoming)}`,
      'cd "$rel"',
      [
        'node scripts/deploy/activate.ts',
        `--base "$HOME/${target.base}"`,
        `--release ${sh(deployable.version)}`,
        `--service ${sh(target.service)}`,
        `--port ${String(target.port)}`,
        `--database ${sh(target.database)}`,
        `--keep-releases ${String(target.keepReleases)}`,
        `--keep-dumps ${String(target.keepDumps)}`,
      ].join(' '),
      // NFR-SEC-014: the nightly backup runs from the current release; start its timer once the
      // backup key exists (npm run secrets -- generate <target> BACKUP_KEY).
      `if [ -f ~/${target.credentials}/BACKUP_KEY.cred ] && [ -f ~/.config/systemd/user/${target.service}-backup.timer ]; then systemctl --user enable --now ${sh(`${target.service}-backup.timer`)} >/dev/null 2>&1; fi`,
    ].join('\n'),
  );
  console.log(`Done: https://${target.domain}/`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
