import { forgetLinks, pendingInvitation } from './core/invitation.ts';
import { transition } from './core/transition.ts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { onRefused, api, type AppInfo, type Session, type User } from './core/api.ts';
import { ScreenBoundary } from './core/ScreenBoundary.tsx';
import { chooseLanguage, createI18n, I18nContext, languageStore, type Catalog } from './core/i18n.ts';
import { useCollapseOnScroll } from './core/collapse.ts';
import { TabIcon } from './core/icons.tsx';
import { Toast } from './core/toast.tsx';
import { Logo } from './core/Logo.tsx';
import { RingsFooter } from './core/RingsFooter.tsx';
import { MeScreen } from './core/MeScreen.tsx';
import { InstallBanner } from './core/InstallBanner.tsx';
import { CoveredContext, SubpageContext } from './core/NavBar.tsx';
import { bookAt, layersAt, openedHere, placeKept, type Layer } from './core/navigate.ts';
import { PersonPage } from './core/PersonPage.tsx';
import { PullIndicator, usePullToRefresh } from './core/PullToRefresh.tsx';
import { GroupSwitcherContext, GroupWidgetsContext, PersonContext, ProfilePhotoContext, SessionContext } from './core/session.ts';
import { PhotoContext } from './core/avatar.tsx';
import { enabledScreens, tabFromPath, visibleTabs, type BookPageProps, type StatusState, type TabDots, type TabDotsProps, type TabId, type WebRegistry } from './core/module.ts';

export interface AppProps {
  readonly registry: WebRegistry;
  readonly catalog: Catalog;
  readonly loadInfo: () => Promise<AppInfo>;
  readonly loadSession: () => Promise<Session>;
  /** Saves the language with the account (NFR-I18N-002). */
  readonly saveLanguage?: (language: string) => Promise<unknown>;
  /** The version built into this frontend. */
  readonly version: string;
  /** The public source repository; the version links to its commit there. */
  readonly repository?: string;
  readonly preferredLanguages?: readonly string[];
  /** How long the logo shows at least on start, so its animation can finish (0: not at all). */
  readonly splashMs?: number;
}

/** Long enough for the rings to draw in; nothing for people who ask for less motion. */
const SPLASH_MS = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 900;

const defaultSaveLanguage = (language: string) => api('PUT', 'auth/language', { language });

/**
 * The app shell: the sign-in screen while nobody is signed in, then the screens of enabled
 * modules behind a bottom tab bar (NFR-UI-002).
 */
export function App({
  registry,
  catalog,
  loadInfo,
  loadSession,
  saveLanguage = defaultSaveLanguage,
  version,
  repository = __APP_REPOSITORY__,
  preferredLanguages = navigator.languages,
  splashMs = SPLASH_MS,
}: AppProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [splashDone, setSplashDone] = useState(splashMs <= 0);
  const [language, setLanguageState] = useState(() => chooseLanguage(Object.keys(catalog), languageStore.load(), preferredLanguages));
  const [path, setPath] = useState(() => window.location.pathname + window.location.search);

  const adoptLanguage = useCallback(
    (user: User | null) => {
      if (user?.language && user.language in catalog) {
        languageStore.save(user.language);
        setLanguageState(user.language);
      }
    },
    [catalog],
  );

  useEffect(() => {
    let active = true;
    Promise.all([loadInfo(), loadSession()]).then(
      ([loadedInfo, loadedSession]) => {
        if (!active) return;
        setInfo(loadedInfo);
        setSession(loadedSession);
        adoptLanguage(loadedSession.user);
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [loadInfo, loadSession, adoptLanguage, attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (splashMs <= 0) return undefined;
    const timer = setTimeout(() => setSplashDone(true), splashMs);
    return () => clearTimeout(timer);
  }, [splashMs]);
  const ready = info !== null && session !== null && splashDone;

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const signedIn = session?.user != null;
  const setLanguage = useCallback(
    (next: string) => {
      languageStore.save(next);
      setLanguageState(next);
      if (signedIn) void saveLanguage(next).catch(() => undefined);
    },
    [signedIn, saveLanguage],
  );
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
  const settingsSections = registry.flatMap((m) => (m.settingsSection && enabled.includes(m.name) ? [m.settingsSection] : []));
  const settingsEnd = registry.flatMap((m) => (m.settingsEnd && enabled.includes(m.name) ? [m.settingsEnd] : []));
  const photoPart = registry.find((m) => m.profilePhoto && enabled.includes(m.name))?.profilePhoto;
  const profilePhoto = useMemo(() => (photoPart ? { Photo: photoPart } : null), [photoPart]);
  const SignIn = registry.find((m) => m.signIn && enabled.includes(m.name))?.signIn;
  const person = registry.find((m) => m.person && enabled.includes(m.name))?.person ?? null;
  const Switcher = registry.find((m) => m.groupSwitcher && enabled.includes(m.name))?.groupSwitcher;
  const groupSwitcher = useMemo(() => (Switcher ? { Switcher } : null), [Switcher]);
  const Widgets = registry.find((m) => m.groupWidgets && enabled.includes(m.name))?.groupWidgets;
  const groupWidgets = useMemo(() => (Widgets ? { Widgets, hasMap: screens.some((s) => s.tab === 'map') } : null), [Widgets, screens]);
  const StatusBar = registry.find((m) => m.statusBar && enabled.includes(m.name))?.statusBar;
  const photos = registry.find((m) => m.photos && enabled.includes(m.name))?.photos ?? null;
  // FR-BOARD-007: the modules' watchers name the tabs with a dot.
  const dotWatchers = registry.flatMap((m) => (m.tabDots && enabled.includes(m.name) ? [{ name: m.name, Watcher: m.tabDots }] : []));
  const [dots, setDots] = useState<Readonly<Record<string, TabDots>>>({});
  const dotsOf = useCallback((name: string, next: TabDots) => {
    setDots((current) => (JSON.stringify(current[name] ?? {}) === JSON.stringify(next) ? current : { ...current, [name]: next }));
  }, []);
  const dotOn = (id: TabId): string | undefined => (id === 'me' ? undefined : Object.values(dots).find((d) => d[id])?.[id]);

  const BookPage = registry.find((m) => m.bookPage && enabled.includes(m.name))?.bookPage;
  // FR-PAGE-001, FR-PROF-007: books' pages and profiles over the tab. All of them stay as they were
  // left, only the topmost shows.
  const layers = useMemo(() => layersAt(path).filter((layer) => (layer.person ? person : BookPage)), [path, person, BookPage]);
  const over = layers.length > 0 ? path : null;
  const nameBelow = (i: number) => layers[i - 1]?.person?.displayName ?? layers[i]?.from ?? t(`tab.${tab}`);

  const open = (next: TabId) => {
    // Tapping a tab, also the current one while a page lies over it, shows the tab itself.
    if (next !== tab || over) window.history.pushState(null, '', `/${next}`);
    transition('fade', () => {
      setPath(`/${next}`);
      const main = document.getElementById('main');
      if (main) main.scrollTop = 0;
    });
  };

  const onSignedIn = (user: User) => {
    setSession((current) => ({ ...current, user }));
    // A new account takes the language it was made in; an existing one brings its own.
    if (user.language && user.language !== language) adoptLanguage(user);
    else if (!user.language) void saveLanguage(language).catch(() => undefined);
  };

  // FR-ACC-002: after sign-out the app shows the sign-in screen, at the start address.
  const signedOut = useCallback(() => {
    // FR-GROUP-015: no invitation link stays on the device.
    forgetLinks();
    window.history.replaceState(null, '', '/');
    transition('fade', () => {
      setPath('/');
      setSession((current) => ({ ...current, user: null }));
    });
  }, []);
  const user = session?.user ?? null;
  // The session ended elsewhere (it ran out, or the password was changed): show the sign-in screen,
  // not an error on every tab. A 401 can mean other things too, so the server is asked first.
  const signedInId = user?.id;
  useEffect(() => {
    if (!signedInId) return undefined;
    let asking = false;
    return onRefused(() => {
      if (asking) return;
      asking = true;
      void loadSession()
        .then((now) => {
          if (!now.user) signedOut();
        })
        .catch(() => undefined)
        .finally(() => {
          asking = false;
        });
    });
  }, [signedInId, loadSession, signedOut]);
  const sessionValue = useMemo(
    () => (user ? { user, update: (next: User) => setSession((current) => ({ ...current, user: next })), signedOut } : null),
    [user, signedOut],
  );

  // NFR-UI-008: while a screen below the tab level shows its navigation bar, the tab title steps back.
  const [subpages, setSubpages] = useState(0);
  const enterSubpage = useCallback(() => {
    setSubpages((n) => n + 1);
    return () => setSubpages((n) => n - 1);
  }, []);
  const subpage = subpages > 0;
  // NFR-UX-009: pull down from the top to reload, once signed in.
  const pulled = usePullToRefresh(ready && signedIn);

  // The screen beneath keeps its place, and Back returns to it; a newly opened one starts at its top.
  const shown = `${tab} ${over ?? ''}`;
  const lastShown = useRef(shown);
  useLayoutEffect(() => {
    const main = document.getElementById('main');
    if (!main || lastShown.current === shown) return;
    main.scrollTop = placeKept();
    lastShown.current = shown;
  }, [shown]);
  const closeOver = () => {
    if (openedHere()) {
      window.history.back();
      return;
    }
    // Opened from a shared address: Back leads to the tab itself.
    window.history.replaceState(null, '', `/${tab}`);
    setPath(`/${tab}`);
  };

  const Screen = screens.find((s) => s.tab === tab)?.component;
  // NFR-UI-005: scrolling down tucks the tab bar in; a new screen brings it back.
  const { collapsed, expand } = useCollapseOnScroll('main', tab);
  // FR-STATUS-002, FR-STATUS-003: whether a book is being read decides the row above the tab bar.
  const [status, setStatus] = useState<StatusState>('loading');
  const reading = Boolean(StatusBar) && status === 'reading';
  const idle = Boolean(StatusBar) && status === 'idle';

  let content;
  if (!ready) {
    content = failed ? (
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
    );
  } else if (!signedIn && SignIn) {
    content = (
      <>
        <SignIn invitation={pendingInvitation()} google={session.google === true} onSignedIn={onSignedIn} />
        {/* NFR-UX-005: below the form, so signing in comes first. */}
        <InstallBanner onSignIn />
      </>
    );
  } else {
    content = (
      <SessionContext.Provider value={sessionValue}>
        <PersonContext.Provider value={person}>
          <PhotoContext.Provider value={photos}>
          <GroupSwitcherContext.Provider value={groupSwitcher}>
          <GroupWidgetsContext.Provider value={groupWidgets}>
          <SubpageContext.Provider value={enterSubpage}>
            <div className="enter" key={tab}>
              {!subpage && <h1>{t(`tab.${tab}`)}</h1>}
              {/* NFR-UX-005: inside the app only on Activity, never on Add, Group, Map or Me. */}
              {!subpage && tab === 'activity' && <InstallBanner />}
              <CoveredContext.Provider value={over !== null}>
                <div className="beneath" hidden={over !== null}>
                  <ScreenBoundary>
                    {Screen ? (
                      <Screen />
                    ) : (
                      <ProfilePhotoContext.Provider value={profilePhoto}>
                        <MeScreen sections={meSections} settings={{ sections: settingsSections, end: settingsEnd, version, repository }} />
                      </ProfilePhotoContext.Provider>
                    )}
                  </ScreenBoundary>
                </div>
              </CoveredContext.Provider>
              {layers.map((layer, i) => (
                <CoveredContext.Provider key={`${String(i)} ${layer.path}`} value={i < layers.length - 1}>
                  <div className="beneath" hidden={i < layers.length - 1}>
                    <LayerPage layer={layer} BookPage={BookPage} back={{ label: nameBelow(i), onClick: closeOver }} />
                  </div>
                </CoveredContext.Provider>
              ))}
              {/* NFR-UI-016: not on the map, which does not scroll; Activity's timeline ends in rings of its own (FR-BOARD-012). */}
              {(over !== null || subpage || (tab !== 'map' && tab !== 'activity')) && <RingsFooter />}
            </div>
          </SubpageContext.Provider>
          </GroupWidgetsContext.Provider>
          </GroupSwitcherContext.Provider>
          </PhotoContext.Provider>
        </PersonContext.Provider>
      </SessionContext.Provider>
    );
  }

  return (
    <I18nContext.Provider value={i18n}>
      <div
        className={`app${ready && signedIn && reading ? ' with-status' : ''}${collapsed ? ' collapsed' : ''}${subpage ? ' with-navbar' : ''}${pulled.phase === 'idle' ? '' : ' pulled'}`}
        style={{ '--pull': `${String(pulled.pull)}px` } as CSSProperties}
      >
        <PullIndicator pull={pulled.pull} phase={pulled.phase} />
        <main id="main">{content}</main>
        <Toast />
        {ready && signedIn && dotWatchers.map(({ name, Watcher }) => <DotWatcher key={name} name={name} Watcher={Watcher} dotsOf={dotsOf} />)}
        {ready && signedIn && StatusBar && (
          <SessionContext.Provider value={sessionValue}>
            <StatusBar openTab={open} onState={setStatus} />
          </SessionContext.Provider>
        )}
        {ready && (signedIn || !SignIn) && (
          <nav className="tabbar" aria-label={t('nav.label')}>
            {/* NFR-UI-005: one highlight that slides behind the current tab; Add has its own round button. */}
            <span
              className={`tab-highlight${tab === 'add' ? ' hidden' : ''}`}
              style={{ '--count': tabs.length, '--index': Math.max(0, tabs.indexOf(tab)) } as CSSProperties}
              aria-hidden="true"
            />
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                className={
                  [id === tab ? 'on' : '', id === 'add' ? 'plus' : '', id === 'add' && idle && signedIn ? 'next-dot' : '', signedIn && id !== tab && dotOn(id) ? 'new-dot' : '']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                aria-current={id === tab ? 'page' : undefined}
                // FR-STATUS-003: the dot on Add says there is no book being read.
                // FR-BOARD-007: a module's dot, e.g. new activity, is named after the tab.
                aria-label={
                  id === 'add' && idle && signedIn
                    ? t('tab.addIdle')
                    : signedIn && id !== tab && dotOn(id)
                      ? `${t(`tab.${id}`)}, ${dotOn(id) ?? ''}`
                      : undefined
                }
                // FR-STATUS-002: the one tab left of a folded bar opens it again.
                onClick={() => (collapsed && id === tab ? expand() : open(id))}
              >
                <TabIcon tab={id} />
                <span className="tab-label">{t(`tab.${id}`)}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
    </I18nContext.Provider>
  );
}

/** A page over the tab. One reference per address, so a book's page does not ask again on every redraw. */
function LayerPage({ layer, BookPage, back }: { readonly layer: Layer; readonly BookPage: ComponentType<BookPageProps> | undefined; readonly back: BookPageProps['back'] }) {
  const book = useMemo(() => bookAt(layer.path), [layer.path]);
  if (layer.person) return <PersonPage person={layer.person} back={back} />;
  return book && BookPage ? <BookPage book={book} back={back} /> : null;
}

/** FR-BOARD-007: one module's dot watcher, with a steady callback so it reports only on change. */
function DotWatcher({
  name,
  Watcher,
  dotsOf,
}: {
  readonly name: string;
  readonly Watcher: ComponentType<TabDotsProps>;
  readonly dotsOf: (name: string, dots: TabDots) => void;
}) {
  const onDots = useCallback((next: TabDots) => dotsOf(name, next), [name, dotsOf]);
  return <Watcher onDots={onDots} />;
}
