import { useEffect, useRef, useState } from 'react';
import { requestsInFlight } from './api.ts';
import { nudge } from './haptics.ts';
import { useI18n } from './i18n.ts';
import { Logo } from './Logo.tsx';
import { requestRefresh } from './refresh.ts';

/** How far the finger moves for each point the screen follows: it gets harder the further it goes. */
const RESISTANCE = 0.5;
/** NFR-UX-009: pulled this far, letting go reloads. */
export const PULL_TO_REFRESH = 72;
const PULL_MAX = 120;
/** Where the loader rests while the screen reloads. */
const RESTING = 60;
/** The loader shows at least this long, so the reload is seen; at most this long it waits. */
const MIN_SPIN_MS = 700;
const MAX_SPIN_MS = 8000;

export type PullPhase = 'idle' | 'pulling' | 'armed' | 'refreshing';

/** Where a pull may start: at the very top, with no sheet open, and not on the map (which pans). */
function mayPull(main: HTMLElement): boolean {
  return main.scrollTop <= 0 && !document.querySelector('[role="dialog"], [role="alertdialog"]') && !main.querySelector('.map-screen');
}

/**
 * NFR-UX-009: pulling the main area down from its top reloads the screen's data: the rings draw
 * in as the finger moves, a nudge says "now", and the rings turn until the data is back.
 */
export function usePullToRefresh(enabled: boolean): { readonly pull: number; readonly phase: PullPhase } {
  const [pull, setPull] = useState(0);
  const [phase, setPhase] = useState<PullPhase>('idle');
  const state = useRef<{ startY: number; startX: number; tracking: boolean; decided: boolean; distance: number; busy: boolean }>({
    startY: 0,
    startX: 0,
    tracking: false,
    decided: false,
    distance: 0,
    busy: false,
  });

  useEffect(() => {
    const main = document.getElementById('main');
    if (!enabled || !main) return undefined;
    const current = state.current;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (current.busy || !touch || event.touches.length > 1 || !mayPull(main)) return;
      Object.assign(current, { startY: touch.clientY, startX: touch.clientX, tracking: true, decided: false, distance: 0 });
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!current.tracking || !touch) return;
      const dy = touch.clientY - current.startY;
      const dx = touch.clientX - current.startX;
      if (!current.decided) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // Sideways, or upwards: an ordinary scroll, not a pull.
        current.decided = true;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          current.tracking = false;
          return;
        }
      }
      // The page itself does not move or bounce while pulled.
      if (event.cancelable) event.preventDefault();
      current.distance = Math.min(PULL_MAX, Math.max(0, dy * RESISTANCE));
      setPull(current.distance);
      setPhase(current.distance >= PULL_TO_REFRESH ? 'armed' : 'pulling');
    };
    const end = () => {
      if (!current.tracking) return;
      current.tracking = false;
      if (current.distance < PULL_TO_REFRESH) {
        setPull(0);
        setPhase('idle');
        return;
      }
      // Letting go is a touch, so the nudge may be felt here.
      nudge();
      current.busy = true;
      setPull(RESTING);
      setPhase('refreshing');
      requestRefresh();
      const began = Date.now();
      const settle = () => {
        const waited = Date.now() - began;
        if (waited < MAX_SPIN_MS && (waited < MIN_SPIN_MS || requestsInFlight() > 0)) {
          setTimeout(settle, 100);
          return;
        }
        current.busy = false;
        setPull(0);
        setPhase('idle');
      };
      // The screens ask again on the next turn; then their requests are counted.
      setTimeout(settle, 100);
    };
    main.addEventListener('touchstart', start, { passive: true });
    main.addEventListener('touchmove', move, { passive: false });
    main.addEventListener('touchend', end);
    main.addEventListener('touchcancel', end);
    return () => {
      main.removeEventListener('touchstart', start);
      main.removeEventListener('touchmove', move);
      main.removeEventListener('touchend', end);
      main.removeEventListener('touchcancel', end);
    };
  }, [enabled]);

  return { pull, phase };
}

/** NFR-UX-009: the rings above the screen while it is pulled and while it reloads. */
export function PullIndicator({ pull, phase }: { readonly pull: number; readonly phase: PullPhase }) {
  const { t } = useI18n();
  if (phase === 'idle' && pull === 0) return null;
  return (
    <div className={`pull-indicator ${phase}`} style={{ height: `${String(pull)}px` }} role={phase === 'refreshing' ? 'status' : undefined} aria-label={phase === 'refreshing' ? t('app.refreshing') : undefined}>
      <Logo progress={phase === 'refreshing' ? 1 : pull / PULL_TO_REFRESH} className="pull-logo" />
    </div>
  );
}
