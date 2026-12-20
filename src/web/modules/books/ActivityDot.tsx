import { useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import type { TabDotsProps } from '../../core/module.ts';
import { onRefresh } from '../../core/refresh.ts';
import { onSeen } from './seen.ts';

/** How often the app asks whether there is something new, while it is open. */
const EVERY_MS = 5 * 60_000;

/**
 * FR-BOARD-007: the dot on the Activity tab while others started or finished books since the
 * person last opened it. Asked on start, when the app comes back to the front, on a pull to
 * refresh and every few minutes; opening Activity clears it.
 */
export function ActivityDot({ onDots }: TabDotsProps) {
  const { t } = useI18n();
  const [unseen, setUnseen] = useState(false);

  useEffect(() => {
    let live = true;
    const ask = () => {
      void api<{ unseen: boolean }>('GET', 'books/board/unseen')
        .then((result) => live && result.ok && setUnseen(result.data.unseen))
        .catch(() => undefined);
    };
    ask();
    const timer = setInterval(ask, EVERY_MS);
    const back = () => document.visibilityState === 'visible' && ask();
    document.addEventListener('visibilitychange', back);
    const stopRefresh = onRefresh(ask);
    const stopSeen = onSeen(() => setUnseen(false));
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      stopRefresh();
      stopSeen();
    };
  }, []);

  useEffect(() => onDots(unseen ? { activity: t('books.newActivity') } : {}), [unseen, onDots, t]);
  return null;
}
