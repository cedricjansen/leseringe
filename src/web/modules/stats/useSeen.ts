import { useEffect, useRef, useState, type RefObject } from 'react';
import { takeTurn } from './turns.ts';

export const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * FR-STATS-006: whether a widget has come into view and its turn has come, so its animation plays
 * where it can be seen and not together with its neighbours'. `ms`: how long the others wait for it.
 */
export function useSeen<T extends Element>(share = 0.35, ms = 900): readonly [RefObject<T | null>, boolean] {
  const element = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element.current || seen) return undefined;
    let giveBack: (() => void) | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.at(-1)?.isIntersecting ?? false;
        if (visible && calm()) setSeen(true);
        else if (visible) giveBack ??= takeTurn(ms, () => setSeen(true));
        else {
          giveBack?.();
          giveBack = null;
        }
      },
      { threshold: share },
    );
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      giveBack?.();
    };
  }, [seen, share, ms]);
  return [element, seen];
}
