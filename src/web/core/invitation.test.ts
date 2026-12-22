// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { captureInvitation, captureReturn, clearInvitation, clearReturnedError, forgetLink, forgetLinks, peekReturnedError, pendingInvitation, rememberedLink, rememberLink } from './invitation.ts';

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

describe('FR-AUTH-004: coming back from Google', () => {
  it('uses the link up when the new account joined, and cleans the address', () => {
    window.history.replaceState(null, '', `/join#${TOKEN}`);
    captureInvitation();
    window.history.replaceState(null, '', '/group?joined=1');
    captureReturn();
    expect(pendingInvitation()).toBeNull();
    expect(window.location.pathname + window.location.search).toBe('/group');
  });

  it('keeps the reason of a failure until it is shown, and only well-formed ones', () => {
    window.history.replaceState(null, '', '/?error=signup_disabled&error_description=x');
    captureReturn();
    expect(peekReturnedError()).toBe('signup_disabled');
    expect(window.location.search).toBe('');
    clearReturnedError();
    expect(peekReturnedError()).toBeNull();
    window.history.replaceState(null, '', '/?error=%3Cscript%3E');
    captureReturn();
    expect(peekReturnedError()).toBeNull();
  });

  it('leaves other addresses alone', () => {
    window.history.replaceState(null, '', '/group?tab=1');
    captureReturn();
    expect(window.location.search).toBe('?tab=1');
  });
});

describe('FR-GROUP-015: the links this device made', () => {
  const later = new Date(Date.now() + 86_400_000).toISOString();
  const link = { id: 'one', token: TOKEN, expiresAt: later };
  afterEach(forgetLinks);

  it('come back while they run, each for its group', () => {
    rememberLink('ada', 'readers', link);
    rememberLink('ada', 'family', { ...link, id: 'two' });
    expect(rememberedLink('ada', 'readers', 'one')).toBe(TOKEN);
    forgetLink('readers');
    expect(rememberedLink('ada', 'readers', 'one')).toBeNull();
    expect(rememberedLink('ada', 'family', 'two')).toBe(TOKEN);
  });

  it('are forgotten when over, replaced by another, or on signing out', () => {
    rememberLink('ada', 'readers', link);
    expect(rememberedLink('ada', 'readers', 'one', Date.parse(later) + 1)).toBeNull();
    expect(rememberedLink('ada', 'readers', 'one')).toBeNull();
    rememberLink('ada', 'readers', link);
    expect(rememberedLink('ada', 'readers', 'newer')).toBeNull();
    rememberLink('ada', 'readers', link);
    forgetLinks();
    expect(localStorage.getItem('or.links')).toBeNull();
  });

  it('are never shown to another account', () => {
    rememberLink('ada', 'readers', link);
    expect(rememberedLink('ben', 'readers', 'one')).toBeNull();
    expect(localStorage.getItem('or.links')).toBeNull();
  });
});
