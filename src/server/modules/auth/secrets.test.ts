import { describe, expect, it } from 'vitest';
import { DEV_SECRETS } from '../../../../scripts/dev-secrets.ts';
import { readAuthSecrets } from './index.ts';

describe('NFR-CFG-004, NFR-SEC-017: keys are kept outside the database and code', () => {
  it('reads the three secrets', () => {
    expect(readAuthSecrets({ ...DEV_SECRETS })).toEqual({
      authSecret: DEV_SECRETS.AUTH_SECRET,
      emailKey: DEV_SECRETS.EMAIL_KEY,
      emailHashKey: DEV_SECRETS.EMAIL_HASH_KEY,
    });
  });

  it('refuses missing or short secrets', () => {
    expect(() => readAuthSecrets({ ...DEV_SECRETS, EMAIL_KEY: undefined })).toThrow(/EMAIL_KEY is missing/);
    expect(() => readAuthSecrets({ ...DEV_SECRETS, AUTH_SECRET: 'short' })).toThrow(/AUTH_SECRET/);
  });

  it('refuses development values in production', () => {
    expect(() => readAuthSecrets({ ...DEV_SECRETS, NODE_ENV: 'production' })).toThrow(/development value/);
  });
});
