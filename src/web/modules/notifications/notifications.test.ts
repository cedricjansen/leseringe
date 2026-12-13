import { describe, expect, it } from 'vitest';
import { keyBytes, supportOf } from './device.ts';

describe('FR-NOTIF-001: which devices can turn notifications on', () => {
  const full = { serviceWorker: true, pushManager: true, notification: true, apple: false, standalone: false };
  it('a browser with push, also on iPhone once the app runs from the home screen', () => {
    expect(supportOf(full)).toBe('yes');
    expect(supportOf({ ...full, apple: true, standalone: true })).toBe('yes');
  });
  it('on iPhone in Safari: first add the app to the home screen', () => {
    expect(supportOf({ ...full, pushManager: false, notification: false, apple: true })).toBe('homeScreenFirst');
  });
  it('elsewhere without push: not possible', () => {
    expect(supportOf({ ...full, pushManager: false })).toBe('no');
  });
  it('turns the server\'s key into the bytes the browser wants', () => {
    expect([...keyBytes('BAEC_w')]).toEqual([4, 1, 2, 255]);
  });
});
