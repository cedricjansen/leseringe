import { defineConfig, devices } from '@playwright/test';
import { DEV_SECRETS } from './scripts/dev-secrets.ts';

const port = 4317;

/** Browser tests run against the built app, served by the real server (see npm test). */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  reporter: 'list',
  // Generous for a busy machine: tests run in parallel against one server.
  expect: { timeout: 10_000 },
  // localhost, not 127.0.0.1: passkeys (FR-AUTH-008) need a domain name.
  use: { baseURL: `http://localhost:${String(port)}` },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium' } }],
  webServer: {
    // The database is brought up to date first, as a deployment does.
    command: 'node scripts/db-migrate.ts && node src/server/main.ts',
    url: `http://127.0.0.1:${String(port)}/api/system/health`,
    env: {
      ...DEV_SECRETS,
      APP_ENV: 'test',
      PORT: String(port),
      // Both ::1 and 127.0.0.1: the browser may try either for localhost.
      HOST: '::',
      // All tests come from one address, many in parallel.
      RATE_LIMIT_PER_MINUTE: '20000',
      DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgres://postgres@127.0.0.1:55432/olympic_reading',
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
