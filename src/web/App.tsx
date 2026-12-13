import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppInfo } from './core/api.ts';
import { chooseLanguage, createI18n, I18nContext, languageStore, type Catalog } from './core/i18n.ts';
import { TabIcon } from './core/icons.tsx';
import { Logo } from './core/Logo.tsx';
import { MeScreen } from './core/MeScreen.tsx';
import { enabledScreens, tabFromPath, visibleTabs, type TabId, type WebRegistry } from './core/module.ts';

export interface AppProps {
  readonly registry: WebRegistry;
  readonly catalog: Catalog;
  readonly loadInfo: () => Promise<AppInfo>;
  /** The version built into this frontend. */
  readonly version: string;
  readonly preferredLanguages?: readonly string[];
  /** How long the logo shows at least on start, so its animation can finish (0: not at all). */
  readonly splashMs?: number;
}

/** Long enough for the rings to draw in; nothing for people who ask for less motion. */
const SPLASH_MS = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 900;

/** The app shell: screens of enabled modules behind a bottom tab bar (NFR-UI-002). */
export function App({ registry, catalog, loadInfo, version, preferredLanguages = navigator.languages, splashMs = SPLASH_MS }: AppProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [splashDone, setSplashDone] = useState(splashMs <= 0);
  const [failed, setFailed] = useState(false);
  const [language, setLanguageState] = useState(() => chooseLanguage(Object.keys(catalog), languageStore.load(), preferredLanguages));
  const [path, setPath] = useState(() => window.location.pathname);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadInfo().then(
      (loaded) => active && setInfo(loaded),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [loadInfo, attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    if (splashMs <= 0) return undefined;
    const timer = setTimeout(() => setSplashDone(true), splashMs);
    return () => clearTimeout(timer);
  }, [splashMs]);
  const ready = info !== null && splashDone;

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setLanguage = useCallback((next: string) => {
    languageStore.save(next);
    setLanguageState(next);
  }, []);
  const i18n = useMemo(() => createI18n(catalog, language, setLanguage), [catalog, language, setLanguage]);
  const { t } = i18n;

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t('app.name');
  }, [language, t]);

  const enabled = useMemo(() => info?.modules ?? [], [info]);
  const screens = useMemo(() => enabledScreens(registry, enabled), [registry, enabled]);
  const tabs = visibleTabs(screens);
  const tab = tabFromPath(path, tabs);
  const meSections = registry.flatMap((m) => (m.meSection && enabled.includes(m.name) ? [m.meSection] : []));

  const open = (next: TabId) => {
    if (next !== tab) window.history.pushState(null, '', `/${next}`);
    setPath(`/${next}`);
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  };

  const Screen = screens.find((s) => s.tab === tab)?.component;

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app">
        <main id="main">
          {!ready ? (
            failed ? (
              <div className="notice" role="alert">
                <p>{t('app.offline')}</p>
                <button type="button" className="link" onClick={retry}>
                  {t('app.retry')}
                </button>
              </div>
            ) : (
              <div className="splash" role="status" aria-label={t('app.loading')}>
                <Logo animate />
                <p className="name">{t('app.name')}</p>
              </div>
            )
          ) : (
            <div className="enter" key={tab}>
              <h1>{t(`tab.${tab}`)}</h1>
              {Screen ? <Screen /> : <MeScreen sections={meSections} version={version} />}
            </div>
          )}
        </main>
        {ready && (
          <nav className="tabbar" aria-label={t('nav.label')}>
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                className={id === tab ? 'on' : undefined}
                aria-current={id === tab ? 'page' : undefined}
                onClick={() => open(id)}
              >
                <TabIcon tab={id} />
                {t(`tab.${id}`)}
              </button>
            ))}
          </nav>
        )}
      </div>
    </I18nContext.Provider>
  );
}
