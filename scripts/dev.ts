import { spawn } from 'node:child_process';
import { DEV_SECRETS } from './dev-secrets.ts';

/** Runs the API server (restarting on change) and the Vite dev server, which forwards /api to it. */
const env = { ...DEV_SECRETS, APP_ENV: 'development', ...process.env, DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgres://postgres@127.0.0.1:55432/olympic_reading' };
const children = [
  spawn(process.execPath, ['--watch', 'src/server/main.ts'], { stdio: 'inherit', env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
];
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    for (const child of children) child.kill();
  });
}
