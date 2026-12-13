import { describe, expect, it } from 'vitest';
import { Cooldown } from './cooldown.ts';

describe('NFR-SEC-007: waiting time between codes', () => {
  it('lets a key through once per period and says how long is left', () => {
    let now = 0;
    const cooldown = new Cooldown(120, () => now);
    expect(cooldown.take('a')).toBe(0);
    now = 1_000;
    expect(cooldown.take('a')).toBe(119);
    expect(cooldown.take('b')).toBe(0);
    now = 119_500;
    expect(cooldown.take('a')).toBe(1);
    now = 120_000;
    expect(cooldown.take('a')).toBe(0);
  });
});
