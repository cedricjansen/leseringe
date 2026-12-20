import { useEffect, useState } from 'react';

/** NFR-UX-009: a pull from the top asks the screens to load their data again. */
const REFRESH = 'leseringe:refresh';

export function requestRefresh(): void {
  window.dispatchEvent(new Event(REFRESH));
}

export function onRefresh(listener: () => void): () => void {
  window.addEventListener(REFRESH, listener);
  return () => window.removeEventListener(REFRESH, listener);
}

/** A number that grows with each pull: put it in a loading effect's dependencies. */
export function useRefresh(): number {
  const [count, setCount] = useState(0);
  useEffect(() => onRefresh(() => setCount((n) => n + 1)), []);
  return count;
}
