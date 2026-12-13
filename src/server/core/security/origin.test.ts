import { describe, expect, it } from 'vitest';
import { isSameOrigin } from './origin.ts';

describe('NFR-SEC-008: protection against cross-site request forgery', () => {
  it('lets reading requests through', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) expect(isSameOrigin(method, undefined, 'leseringe.de')).toBe(true);
  });

  it('accepts changes from the same site, with or without default ports', () => {
    expect(isSameOrigin('POST', 'https://leseringe.de', 'leseringe.de')).toBe(true);
    expect(isSameOrigin('DELETE', 'https://leseringe.de', 'leseringe.de:443')).toBe(true);
    expect(isSameOrigin('PATCH', 'http://localhost:5173', 'localhost:5173')).toBe(true);
  });

  it('refuses changes from other sites, without Origin, or with odd values', () => {
    expect(isSameOrigin('POST', 'https://evil.example', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', 'https://leseringe.de.evil.example', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', 'https://staging.leseringe.de', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', 'https://leseringe.de:8443', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', undefined, 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', 'null', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('POST', 'file://', 'leseringe.de')).toBe(false);
    expect(isSameOrigin('PUT', 'https://leseringe.de', undefined)).toBe(false);
  });
});
