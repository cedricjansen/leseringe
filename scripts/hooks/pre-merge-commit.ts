import { execFileSync, spawnSync } from 'node:child_process';

/** Merges into main only when the full check passes (NFR-REL-005). */
const branch = execFileSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { encoding: 'utf8' }).trim();
if (branch === 'main') {
  console.log('Merging into main: running npm run check');
  const result = spawnSync('npm run check', { stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    console.error('npm run check failed: the merge into main was stopped.');
    process.exit(1);
  }
}
