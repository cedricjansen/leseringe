import { useEffect, useRef, type MouseEvent } from 'react';

/** FR-BOARD-011: how soon a second tap must follow to make a double tap. */
export const DOUBLE_TAP_MS = 300;

/** The heart a double tap adds; the same as the picker's (FR-BOARD-006). */
export const HEART = '❤️';

/** Sent on the double-tapped card; the entry's own reactions add the heart. */
export const HEART_EVENT = 'leseringe:heart';

/** Controls whose taps are their own, never part of a double tap: buttons, links, fields, the thread. */
const OWN = 'button:not([data-double-tap]), a, input, textarea, select, label, .thread, [role="dialog"]';

/**
 * FR-BOARD-011: a double tap on an entry's card or cover sends HEART_EVENT on the card and calls
 * `onDouble`. Taps on the card's own controls are left alone. A single tap on an element marked
 * `data-double-tap` (the cover) runs `onSingle`, which opens the book, once no second tap follows.
 */
export function useDoubleTap(onDouble: () => void, onSingle?: () => void): (event: MouseEvent<HTMLElement>) => void {
  const last = useRef(-Infinity);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  return (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(OWN)) {
      last.current = -Infinity;
      return;
    }
    clearTimeout(pending.current);
    if (event.timeStamp - last.current <= DOUBLE_TAP_MS) {
      last.current = -Infinity;
      event.currentTarget.dispatchEvent(new Event(HEART_EVENT));
      onDouble();
      return;
    }
    last.current = event.timeStamp;
    if (onSingle && target?.closest('[data-double-tap]')) pending.current = setTimeout(onSingle, DOUBLE_TAP_MS);
  };
}
