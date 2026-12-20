import { describe, expect, it } from 'vitest';
import { nextCollapsed } from './collapse.ts';

describe('NFR-UI-005: the tab bar tucks in while scrolling down', () => {
  it('tucks in when scrolling down past the top', () => {
    expect(nextCollapsed(100, 200)).toBe(true);
  });

  it('comes back when scrolling up', () => {
    expect(nextCollapsed(300, 200)).toBe(false);
  });

  it('always shows near the top', () => {
    expect(nextCollapsed(10, 30)).toBe(false);
    expect(nextCollapsed(200, 0)).toBe(false);
  });

  it('ignores small movements, so a finger does not make it flicker', () => {
    expect(nextCollapsed(200, 205)).toBeNull();
    expect(nextCollapsed(200, 195)).toBeNull();
  });
});
