import { useCallback, useEffect, useMemo, useState } from 'react';

/** Scrolling less than this does not change anything, so a finger's jitter does not flicker the bar. */
const STEP = 8;
/** Near the top the bars always show. */
const TOP = 40;

/**
 * NFR-UI-005: whether the tab bar is tucked in after scrolling from `previous` to `current`.
 * Down tucks it in, up or reaching the top brings it back. Returns null for "no change".
 */
export function nextCollapsed(previous: number, current: number): boolean | null {
  if (current <= TOP) return false;
  if (Math.abs(current - previous) < STEP) return null;
  return current > previous;
}

/**
 * Follows the scrolling of the element with this id; `reset` brings the bars back when it changes.
 * `expand` brings them back on request, e.g. when the one tab left of a folded bar is tapped
 * (FR-STATUS-002); the next scroll down tucks them in again.
 */
export function useCollapseOnScroll(id: string, reset: unknown): { readonly collapsed: boolean; readonly expand: () => void } {
  // Kept with this visit of the screen, so each new visit starts with the bars shown.
  const visit = useMemo(() => ({ reset }), [reset]);
  const [state, setState] = useState<{ readonly for: object; readonly collapsed: boolean }>({ for: visit, collapsed: false });

  useEffect(() => {
    const element = document.getElementById(id);
    if (!element) return undefined;
    let last = element.scrollTop;
    const onScroll = () => {
      const next = nextCollapsed(last, element.scrollTop);
      if (next === null) return;
      last = element.scrollTop;
      setState({ for: visit, collapsed: next });
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, [id, visit]);

  const expand = useCallback(() => setState({ for: visit, collapsed: false }), [visit]);
  return { collapsed: state.for === visit && state.collapsed, expand };
}
