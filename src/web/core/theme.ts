/** NFR-UI-015: the appearance, chosen in Settings and kept on this device. */
export type Theme = 'light' | 'auto' | 'dark';

export const THEMES: readonly Theme[] = ['light', 'auto', 'dark'];
const STORAGE_KEY = 'theme';
/** The browser bar colours, as in index.html. */
const BAR = { light: '#f2f2f7', dark: '#000000' } as const;
const QUERY = '(prefers-color-scheme: dark)';

export function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

/** Whether dark colours are shown now. */
export function isDark(): boolean {
  const chosen = document.documentElement.getAttribute('data-theme');
  if (chosen === 'dark') return true;
  if (chosen === 'light') return false;
  return typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

/** Applies and keeps the choice; screens that draw their own colours hear "themechange". */
export function setTheme(theme: Theme): void {
  try {
    if (theme === 'auto') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Private mode or storage switched off: the choice lasts for this visit only.
  }
  const root = document.documentElement;
  if (theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((meta, index) => {
    // Auto: back to one colour per device setting, as in index.html.
    meta.setAttribute('content', theme === 'auto' ? (index === 0 ? BAR.light : BAR.dark) : BAR[theme]);
  });
  window.dispatchEvent(new Event('themechange'));
}

/** Calls back when the shown colours may have changed: a choice here, or the device's setting. */
export function onThemeChange(callback: () => void): () => void {
  const scheme = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  scheme?.addEventListener('change', callback);
  window.addEventListener('themechange', callback);
  return () => {
    scheme?.removeEventListener('change', callback);
    window.removeEventListener('themechange', callback);
  };
}
