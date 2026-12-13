/**
 * Stand-in secrets for local development and tests only. The app refuses them in production
 * (NODE_ENV=production), where real ones come from npm run secrets.
 */
export const DEV_SECRETS = {
  AUTH_SECRET: 'dev-auth-secret-for-local-use-only-0001',
  EMAIL_KEY: 'dev-email-key-for-local-use-only-00002',
  EMAIL_HASH_KEY: 'dev-email-hash-key-for-local-use-only-3',
  // A P-256 private key for push messages (32 bytes); development only.
  PUSH_KEY: 'tTGE7upe0wA5lFqLTtmRCcuDIdfliGX6fxLZV/Uds58=',
} as const;
