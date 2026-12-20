import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './i18n.ts';

/**
 * NFR-UI-008: the shell's hook for screens below the tab level. A navigation bar calls it while
 * it shows; the shell then hides its large tab title and the home-screen banner, and the returned
 * function gives them back.
 */
export const SubpageContext = createContext<(() => () => void) | null>(null);

/**
 * FR-PAGE-001: true for a screen kept open beneath a book's page: its navigation bar steps aside
 * until the page is closed, so the screen comes back as it was left.
 */
export const CoveredContext = createContext(false);

/** Longer names of the screen behind show as "Back". */
const BACK_LABEL_MAX = 12;

export interface NavBarProps {
  /** Where the back button leads, named after the screen it returns to. */
  readonly back: { readonly label: string; readonly onClick: () => void };
  readonly title: string;
  /** At most two actions on the right, e.g. Save. */
  readonly actions?: ReactNode;
}

/**
 * NFR-UI-007, NFR-UI-008: the floating glass navigation bar of a screen below the tab level:
 * back button on the left, the title, actions on the right. It is drawn outside the scrolling
 * content, so it stays in place while the screen scrolls.
 */
export function NavBar({ back, title, actions }: NavBarProps) {
  const { t } = useI18n();
  const enter = useContext(SubpageContext);
  const covered = useContext(CoveredContext);
  useEffect(() => (covered ? undefined : enter?.()), [enter, covered]);
  if (covered) return null;
  return createPortal(
    <header className="navbar">
      <button type="button" className="nav-back glass" onClick={back.onClick} aria-label={t('nav.back', { label: back.label })}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
        {/* As on iOS: a long name of the screen behind becomes just "Back"; screen readers hear it all. */}
        <span className="one">{Array.from(back.label).length > BACK_LABEL_MAX ? t('nav.backShort') : back.label}</span>
      </button>
      <h1 className="nav-title one">{title}</h1>
      <span className="nav-actions">{actions}</span>
    </header>,
    document.body,
  );
}
