import { useContext, useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CoveredContext } from '../../core/NavBar.tsx';
import { calm } from './useSeen.ts';

/** How much of the first widget must be in view before the hint has done its work. */
const SEEN = 0.6;

/** FR-STATS-011: a small glass button above the tab bar that invites to scroll down to the widgets. */
export function ScrollHint({ text, to, first }: { readonly text: string; readonly to: RefObject<HTMLElement | null>; readonly first: RefObject<HTMLElement | null> }) {
  const covered = useContext(CoveredContext);
  const [done, setDone] = useState(true);
  useEffect(() => {
    const element = first.current;
    if (!element) return undefined;
    // The tab bar covers the lowest part of the screen: what is behind it is not in view. Whatever
    // was scrolled past counts as seen, also after a jump: the watched area has no end upwards.
    const observer = new IntersectionObserver((entries) => setDone((entries.at(-1)?.intersectionRatio ?? 0) >= SEEN), {
      root: element.closest('#main'),
      threshold: [0, SEEN],
      rootMargin: '100000px 0px -96px 0px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [first]);
  const app = document.querySelector('.app');
  if (covered || !app) return null;
  return createPortal(
    <button type="button" className={`scroll-hint glass${done ? ' done' : ''}`} onClick={() => to.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })}>
      {text}
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 9l7 7 7-7" />
      </svg>
    </button>,
    app,
  );
}
