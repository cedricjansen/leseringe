// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalog } from './catalog.ts';
import { createI18n, I18nContext } from './i18n.ts';
import { PULL_TO_REFRESH, PullIndicator, usePullToRefresh } from './PullToRefresh.tsx';
import { onRefresh } from './refresh.ts';

function Shell({ children }: { readonly children?: React.ReactNode }) {
  const pulled = usePullToRefresh(true);
  return (
    <>
      <PullIndicator pull={pulled.pull} phase={pulled.phase} />
      <p data-testid="phase">{pulled.phase}</p>
      {children}
    </>
  );
}

const touch = (type: string, x: number, y: number) => {
  const main = document.getElementById('main');
  if (!main) throw new Error('no main');
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { touches: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
  act(() => {
    main.dispatchEvent(event);
  });
  return event;
};

describe('NFR-UX-009: pull to refresh', () => {
  let refreshed: ReturnType<typeof vi.fn<() => void>>;
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    const main = document.createElement('main');
    main.id = 'main';
    document.body.appendChild(main);
    refreshed = vi.fn<() => void>();
    stop = onRefresh(refreshed);
    vi.stubGlobal('navigator', { ...navigator, vibrate: vi.fn() });
  });
  afterEach(() => {
    stop();
    cleanup();
    document.getElementById('main')?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const show = (children?: React.ReactNode) =>
    render(
      <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
        <Shell>{children}</Shell>
      </I18nContext.Provider>,
    );
  const phase = () => screen.getByTestId('phase').textContent;

  it('a pull past the line from the top reloads, with a nudge, and the rings turn until done', () => {
    show();
    touch('touchstart', 100, 100);
    const moving = touch('touchmove', 100, 100 + PULL_TO_REFRESH);
    expect(phase()).toBe('pulling');
    // The page does not scroll or bounce while pulled.
    expect(moving.defaultPrevented).toBe(true);
    touch('touchmove', 100, 100 + 2 * PULL_TO_REFRESH + 10);
    expect(phase()).toBe('armed');
    touch('touchend', 0, 0);
    expect(phase()).toBe('refreshing');
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status', { name: 'Reloading' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    expect(phase()).toBe('idle');
  });

  it('a short pull springs back without reloading', () => {
    show();
    touch('touchstart', 100, 100);
    touch('touchmove', 100, 140);
    touch('touchend', 0, 0);
    expect(phase()).toBe('idle');
    expect(refreshed).not.toHaveBeenCalled();
  });

  it('sideways or upwards is an ordinary scroll', () => {
    show();
    touch('touchstart', 100, 100);
    touch('touchmove', 180, 120);
    touch('touchmove', 180, 400);
    expect(phase()).toBe('idle');
    touch('touchend', 0, 0);
    touch('touchstart', 100, 300);
    touch('touchmove', 100, 200);
    expect(phase()).toBe('idle');
  });

  it('not when scrolled down, nor while a sheet is open', () => {
    show(<div role="dialog" aria-label="Sheet" />);
    touch('touchstart', 100, 100);
    touch('touchmove', 100, 400);
    expect(phase()).toBe('idle');
    cleanup();
    show();
    const main = document.getElementById('main');
    if (main) main.scrollTop = 50;
    touch('touchstart', 100, 100);
    touch('touchmove', 100, 400);
    expect(phase()).toBe('idle');
  });
});
