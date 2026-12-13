import { describe, expect, it } from 'vitest';
import { googleErrorKey } from './AuthScreen.tsx';

describe('FR-AUTH-004, FR-AUTH-006: why sign-in with Google failed', () => {
  it('explains a missing account and a dead link, and says nothing when cancelled', () => {
    expect(googleErrorKey('signup_disabled')).toBe('auth.error.googleNoAccount');
    expect(googleErrorKey('invitation_invalid')).toBe('auth.error.invitation');
    expect(googleErrorKey('access_denied')).toBeNull();
    expect(googleErrorKey(null)).toBeNull();
    expect(googleErrorKey('state_mismatch')).toBe('auth.error.google');
  });
});
