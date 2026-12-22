// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { nextCollapsed, scrollQuietly, useCollapseOnScroll } from './collapse.ts';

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

describe('NFR-UI-005: the app scrolling by itself', () => {
  it('leaves the bars as they are; the reader scrolling on tucks them in', () => {
    const main = document.createElement('main');
    main.id = 'main';
    document.body.append(main);
    const { result } = renderHook(() => useCollapseOnScroll('main', 'me'));
    const scrolled = () => act(() => void main.dispatchEvent(new Event('scroll')));
    scrollQuietly(main, 200);
    scrolled();
    expect(result.current.collapsed).toBe(false);
    // No movement, no event: the reader's next scroll is not mistaken for the app's.
    scrollQuietly(main, 200);
    main.scrollTop = 300;
    scrolled();
    expect(result.current.collapsed).toBe(true);
  });
});
