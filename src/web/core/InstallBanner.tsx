import { useState, useSyncExternalStore } from 'react';
import { useI18n } from './i18n.ts';
import { currentDevice, installWay, isSnoozed, onInstallChange, promptInstall, snooze } from './install.ts';

function ShareIcon() {
  return (
    <svg className="install-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6v10h12V10h-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AddIcon() {
  return (
    <svg className="install-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 8v8M8 12h8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

const way = () => installWay(currentDevice());

/**
 * NFR-UX-002: how to add the app to the home screen, unless it already runs from there.
 * `prominent` on the sign-in page (closed only until the next visit); otherwise a slim banner
 * whose "Not now" holds it back for two weeks.
 */
export function InstallBanner({ prominent = false }: { readonly prominent?: boolean }) {
  const { t } = useI18n();
  const current = useSyncExternalStore(onInstallChange, way, () => 'none' as const);
  const [closed, setClosed] = useState(() => !prominent && isSnoozed(localStorage, Date.now()));
  if (current === 'none' || closed) return null;

  const close = () => {
    if (!prominent) snooze(localStorage, Date.now());
    setClosed(true);
  };

  return (
    <section className={`card install${prominent ? ' prominent' : ''}`} aria-label={t('install.label')}>
      <img className="install-icon" src="/apple-touch-icon.png" alt="" />
      <div className="grow">
        <b>{t('install.title')}</b>
        {current === 'steps' ? (
          prominent ? (
            <ol className="install-steps">
              <li>
                <ShareIcon /> {t('install.stepShare')}
              </li>
              <li>
                <AddIcon /> {t('install.stepAdd')}
              </li>
            </ol>
          ) : (
            <p className="sub">{t('install.short')}</p>
          )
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
