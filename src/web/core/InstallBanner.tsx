import { useState, useSyncExternalStore } from 'react';
import { useI18n } from './i18n.ts';
import { currentDevice, installWay, isSnoozed, onInstallChange, promptInstall, snooze } from './install.ts';

const way = () => installWay(currentDevice());

/**
 * NFR-UX-002, NFR-UX-005: how to add the app to the home screen, unless it already runs from
 * there: one compact row, below the form on the sign-in page (closed only until the next visit)
 * and on Activity, where "Not now" holds it back for two weeks.
 */
export function InstallBanner({ onSignIn = false }: { readonly onSignIn?: boolean }) {
  const { t } = useI18n();
  const current = useSyncExternalStore(onInstallChange, way, () => 'none' as const);
  const [closed, setClosed] = useState(() => !onSignIn && isSnoozed(localStorage, Date.now()));
  if (current === 'none' || closed) return null;

  const close = () => {
    if (!onSignIn) snooze(localStorage, Date.now());
    setClosed(true);
  };

  return (
    <section className="card install" aria-label={t('install.label')}>
      <img className="install-icon" src="/apple-touch-icon.png" alt="" />
      <div className="grow">
        <b className="one">{t('install.title')}</b>
        {current === 'steps' ? (
          <p className="sub">{t('install.short')}</p>
        ) : (
          <button type="button" className="link" onClick={() => void promptInstall()}>
            {t('install.button')}
          </button>
        )}
      </div>
      <button type="button" className="install-close" aria-label={t('install.later')} onClick={close}>
        ×
      </button>
    </section>
  );
}
