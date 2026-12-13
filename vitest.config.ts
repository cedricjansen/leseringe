import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { DEV_SECRETS } from './scripts/dev-secrets.ts';

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('0.0.0-0000000'), __APP_REPOSITORY__: JSON.stringify('https://github.com/cedricjansen/leseringe') },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'tests/**/*.test.ts', 'eslint-rules/**/*.test.js'],
    environment: 'node',
    globalSetup: ['tests/global-setup.ts'],
    testTimeout: 30_000,
    env: { ...DEV_SECRETS },
  },
});
