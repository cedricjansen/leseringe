// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { captureInvitation, clearInvitation, pendingInvitation } from './invitation.ts';

const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123-_6';

afterEach(() => {
  clearInvitation();
  window.history.replaceState(null, '', '/');
});

describe('NFR-SEC-022, FR-AUTH-006: opening an invitation link', () => {
  it('keeps the token from after "#" and takes it out of the address bar', () => {
    window.history.replaceState(null, '', `/join#${TOKEN}`);
    captureInvitation();
    expect(pendingInvitation()).toBe(TOKEN);
    expect(window.location.pathname + window.location.hash).toBe('/group');
    clearInvitation();
    expect(pendingInvitation()).toBeNull();
  });

  it('ignores other addresses and malformed tokens', () => {
    window.history.replaceState(null, '', `/me#${TOKEN}`);
    captureInvitation();
    expect(pendingInvitation()).toBeNull();
    window.history.replaceState(null, '', '/join#short');
    captureInvitation();
    expect(pendingInvitation()).toBeNull();
    expect(window.location.pathname).toBe('/group');
  });
});
