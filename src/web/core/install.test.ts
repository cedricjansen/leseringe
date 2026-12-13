import { describe, expect, it } from 'vitest';
import { installWay, isApple, isSnoozed, snooze, SNOOZE_MS } from './install.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';

describe('NFR-UX-002: the way to the home screen, for each device', () => {
  it('gives steps on iPhone and iPad, a button where the browser offers one, nothing elsewhere', () => {
    expect(installWay({ userAgent: IPHONE, maxTouchPoints: 5, standalone: false, canPrompt: false })).toBe('steps');
    expect(installWay({ userAgent: IPAD, maxTouchPoints: 5, standalone: false, canPrompt: false })).toBe('steps');
    expect(isApple({ userAgent: IPAD, maxTouchPoints: 0 })).toBe(false);
    expect(installWay({ userAgent: ANDROID, maxTouchPoints: 5, standalone: false, canPrompt: true })).toBe('button');
    expect(installWay({ userAgent: ANDROID, maxTouchPoints: 5, standalone: false, canPrompt: false })).toBe('none');
  });
  it('shows nothing once the app runs from the home screen', () => {
    expect(installWay({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true, canPrompt: false })).toBe('none');
    expect(installWay({ userAgent: ANDROID, maxTouchPoints: 5, standalone: true, canPrompt: true })).toBe('none');
  });
  it('after "Not now", waits two weeks', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(isSnoozed(storage, 1000)).toBe(false);
    snooze(storage, 1000);
    expect(isSnoozed(storage, 1000 + SNOOZE_MS - 1)).toBe(true);
    expect(isSnoozed(storage, 1000 + SNOOZE_MS + 1)).toBe(false);
  });
});
