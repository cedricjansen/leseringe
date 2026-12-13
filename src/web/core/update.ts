/** How often a resumed app asks the server for its version, at most. */
export const CHECK_INTERVAL_MS = 60_000;

/**
 * NFR-REL-004: open apps move to a new release without reinstalling. The page itself is never
 * cached (see the server), so a reload fetches the new release. An app on the home screen is
 * often resumed rather than restarted; it then compares versions and reloads when they differ.
 */
export function watchForUpdates(options: {
  readonly current: string;
  readonly fetchVersion: () => Promise<string>;
  readonly reload: () => void;
  readonly now?: () => number;
  readonly target?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;
}): () => void {
  const now = options.now ?? Date.now;
  const target = options.target ?? document;
  let last = now();
  const check = async () => {
    if (target.visibilityState !== 'visible' || now() - last < CHECK_INTERVAL_MS) return;
    last = now();
    try {
      if ((await options.fetchVersion()) !== options.current) options.reload();
    } catch {
      // Offline: try again next time.
    }
  };
  const listener = () => void check();
  target.addEventListener('visibilitychange', listener);
  return () => target.removeEventListener('visibilitychange', listener);
}
