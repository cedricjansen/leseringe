import { describe, expect, it } from 'vitest';
import { initialOf, photoUrl } from '../../core/avatar.tsx';
import { fitWithin, UPLOAD_SIDE } from './shrink.ts';

describe('FR-PROF-002: a photo, or the initial without one', () => {
  it('addresses a photo by its version, so a new photo is fetched anew', () => {
    expect(photoUrl('u1', { u1: 'abc123' })).toBe('/api/photos/u1?v=abc123');
    expect(photoUrl('u2', { u1: 'abc123' })).toBeNull();
  });
  it('takes the first letter of the name, also beyond plain ASCII', () => {
    expect(initialOf('ada')).toBe('A');
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('😀 Joy')).toBe('😀');
    expect(initialOf('')).toBe('?');
  });
});

describe('NFR-SEC-010: photos are made small on the phone before they are sent', () => {
  it('keeps the shape and shrinks the longest side to the upload size, never enlarging', () => {
    expect(fitWithin(4032, 3024, UPLOAD_SIDE)).toEqual({ width: 1024, height: 768 });
    expect(fitWithin(3024, 4032, UPLOAD_SIDE)).toEqual({ width: 768, height: 1024 });
    expect(fitWithin(300, 200, UPLOAD_SIDE)).toEqual({ width: 300, height: 200 });
  });
});
