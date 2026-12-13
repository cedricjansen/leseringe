import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Points git at the project's hooks. Does nothing outside a git checkout (e.g. on the server). */
const root = resolve(import.meta.dirname, '..');
if (existsSync(join(root, '.git'))) {
  try {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: root, stdio: 'ignore' });
  } catch {
    // git is not installed: nothing to set up.
  }
}
