import { flushSync } from 'react-dom';

/** How a change of page moves: deeper slides in from the right, back slides out, tabs cross-fade. */
export type Direction = 'forward' | 'back' | 'fade';

interface ViewTransitionDocument {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
}

/**
 * Shows a change of page with an animation, as on the iPhone (NFR-UI-001). Uses the browser's
 * view transitions where available; elsewhere, and with reduced motion, the change happens at once.
 */
export function transition(direction: Direction, update: () => void, doc: Document = document): void {
  const start = (doc as Document & ViewTransitionDocument).startViewTransition;
  const reduced = doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (!start || reduced) {
    update();
    return;
  }
  const root = doc.documentElement;
  root.dataset['nav'] = direction;
  const running = start.call(doc, () => flushSync(update));
  void running.finished.finally(() => {
    if (root.dataset['nav'] === direction) delete root.dataset['nav'];
  });
}

/** forward when going deeper, back when going up, fade between pages at the same level. */
export function directionBetween(from: number, to: number): Direction {
  if (to > from) return 'forward';
  if (to < from) return 'back';
  return 'fade';
}
