import { useEffect, useRef, useState, type RefObject } from 'react';

export const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** FR-STATS-006: whether a widget has come into view, so its animation plays where it can be seen. */
export function useSeen<T extends Element>(share = 0.35): readonly [RefObject<T | null>, boolean] {
  const element = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element.current || seen) return undefined;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: share });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [seen, share]);
  return [element, seen];
}
