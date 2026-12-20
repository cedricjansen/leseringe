// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalog } from './catalog.ts';
import { createI18n, I18nContext } from './i18n.ts';
import { isDark, onThemeChange } from './theme.ts';
import { ThemeSwitch } from './ThemeSwitch.tsx';

describe('NFR-UI-015: Light · Auto · Dark', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.head.replaceChildren(
      ...['#f2f2f7', '#000000'].map((colour) => Object.assign(document.createElement('meta'), { name: 'theme-color', content: colour })),
    );
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const show = () =>
    render(
      <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
        <ThemeSwitch />
      </I18nContext.Provider>,
    );
  const options = () => screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'));
  const colours = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));

  it('offers sun (Light), Auto, moon (Dark) as symbols, with Auto in the middle and chosen by default, following the device', () => {
    show();
    expect(options()).toEqual(['Light', 'Auto', 'Dark']);
    expect(screen.getByRole('radio', { name: 'Auto' })).toHaveProperty('ariaChecked', 'true');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    // The stubbed device is in dark mode.
    expect(isDark()).toBe(true);
  });

  it('applies a choice at once, to the page and the browser bar, keeps it and tells the map', () => {
    const heard = vi.fn();
    const stop = onThemeChange(heard);
    show();
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(isDark()).toBe(false);
    expect(colours()).toEqual(['#f2f2f7', '#f2f2f7']);
    expect(localStorage.getItem('theme')).toBe('light');
    expect(heard).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(colours()).toEqual(['#000000', '#000000']);

    fireEvent.click(screen.getByRole('radio', { name: 'Auto' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('theme')).toBeNull();
    expect(colours()).toEqual(['#f2f2f7', '#000000']);
    stop();
  });

  it('shows the kept choice when opened again', () => {
    localStorage.setItem('theme', 'dark');
    show();
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveProperty('ariaChecked', 'true');
  });
});
