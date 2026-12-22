import { useEffect, useState } from 'react';

/** "1:45" for 105 seconds. */
export function formatWait(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

/** NFR-SEC-007: counts down until the next code may be asked for, as the server says. */
export function useWait(): { waitSeconds: number; startWait: (seconds: number | undefined) => void } {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return {
    waitSeconds: Math.max(0, Math.ceil((until - now) / 1000)),
    startWait: (seconds) => {
      setNow(Date.now());
      setUntil(Date.now() + (seconds ?? 0) * 1000);
    },
  };
}
