// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { App } from './App.tsx';
import { NavBar } from './core/NavBar.tsx';
import { catalog } from './core/catalog.ts';
import { createI18n, I18nContext } from './core/i18n.ts';
import type { BookPageProps, StatusBarProps, StatusState, WebRegistry } from './core/module.ts';
import { bookAddress, bookFromLocation, openBook } from './core/navigate.ts';

/** A screen that can open a page below the tab level, as the Group tab opens a member. */
function GroupWithMember() {
  const [open, setOpen] = useState(false);
  if (open) return <NavBar back={{ label: 'Group', onClick: () => setOpen(false) }} title="Ben" />;
  return (
    <button type="button" onClick={() => setOpen(true)}>
      open member
    </button>
  );
}

const registry: WebRegistry = [
  { name: 'board', screens: [{ tab: 'activity', component: () => <p>board screen</p> }] },
  { name: 'map', screens: [{ tab: 'map', component: () => <p>map screen</p> }] },
  { name: 'books', screens: [{ tab: 'add', component: () => <p>add screen</p> }] },
  { name: 'groups', screens: [{ tab: 'group', component: GroupWithMember }] },
  {
    name: 'profile',
    screens: [],
    meSection: () => <p>profile section</p>,
    settingsSection: () => <p>account section</p>,
    settingsEnd: () => <button type="button">Sign out</button>,
  },
];
const ALL = ['board', 'map', 'books', 'groups', 'profile'];
const VERSION = '1.2.0-abcdef0';
const ANNA = { id: '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b', displayName: 'Anna', language: null };
const signedIn = async () => ({ user: ANNA });

function renderApp(modules: string[] = ALL, languages: string[] = ['en-GB'], modulesInUse: WebRegistry = registry) {
  return render(
    <App registry={modulesInUse} catalog={catalog} version={VERSION} splashMs={0} preferredLanguages={languages} loadSession={signedIn} saveLanguage={async () => undefined} loadInfo={async () => ({ version: VERSION, modules })} />,
  );
}

/** FR-ACC-007: Settings opens from the gear on the Me screen. */
const openSettings = async (label = 'Settings') => fireEvent.click(await screen.findByRole('button', { name: label }));

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

describe('NFR-CFG-001: the frontend shows only enabled modules', () => {
  it('renders screens and tabs of the modules the server reports', async () => {
    renderApp(['board']);
    expect(await screen.findByText('board screen')).toBeTruthy();
    const nav = screen.getByRole('navigation');
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Activity', 'Me']);
  });
});

describe('NFR-UI-002: bottom tab bar', () => {
  it('shows Activity, Map, Add, Group, Me in order', async () => {
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Screens' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Activity', 'Map', 'Add', 'Group', 'Me']);
  });

  it('switches screens and keeps the tab in the address', async () => {
    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'Map' }));
    expect(screen.getByText('map screen')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Map');
    expect(window.location.pathname).toBe('/map');
    expect(screen.getByRole('button', { name: 'Map' }).getAttribute('aria-current')).toBe('page');
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('board screen')).toBeTruthy();
  });

  it('NFR-UI-005: Add is the round button; a highlight follows the current tab', async () => {
    renderApp();
    const nav = await screen.findByRole('navigation', { name: 'Screens' });
    expect(screen.getByRole('button', { name: 'Add' }).classList.contains('plus')).toBe(true);
    const highlight = nav.querySelector<HTMLElement>('.tab-highlight');
    expect(highlight?.style.getPropertyValue('--count')).toBe('5');
    expect(highlight?.style.getPropertyValue('--index')).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    expect(highlight?.style.getPropertyValue('--index')).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(highlight?.classList.contains('hidden')).toBe(true);
  });

  it('NFR-UI-005: scrolling down tucks the bar in, scrolling up and a new screen bring it back', async () => {
    const { container } = renderApp();
    await screen.findByText('board screen');
    const main = document.getElementById('main') as HTMLElement;
    const app = container.querySelector('.app') as HTMLElement;
    const scrollTo = (y: number) => {
      main.scrollTop = y;
      fireEvent.scroll(main);
    };
    scrollTo(300);
    expect(app.classList.contains('collapsed')).toBe(true);
    scrollTo(200);
    expect(app.classList.contains('collapsed')).toBe(false);
    scrollTo(400);
    expect(app.classList.contains('collapsed')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    expect(app.classList.contains('collapsed')).toBe(false);
    // Coming back to a screen left with the bar tucked in shows it again.
    fireEvent.click(screen.getByRole('button', { name: 'Activity' }));
    expect(app.classList.contains('collapsed')).toBe(false);
  });

  it('offers to try again when the server cannot be reached', async () => {
    let fail = true;
    render(
      <App
        registry={registry}
        catalog={catalog}
        version={VERSION}
        splashMs={0}
        preferredLanguages={['en']}
        loadSession={signedIn}
        loadInfo={async () => {
          if (fail) throw new Error('offline');
          return { version: VERSION, modules: ALL };
        }}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('No connection');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('board screen')).toBeTruthy();
  });
});

describe('NFR-UI-001: a calm start', () => {
  it('shows the animated logo until the app is ready and the rings have drawn in', async () => {
    render(<App registry={registry} catalog={catalog} version={VERSION} splashMs={50} preferredLanguages={['en']} loadSession={signedIn} loadInfo={async () => ({ version: VERSION, modules: ALL })} />);
    const splash = screen.getByRole('status', { name: 'Loading…' });
    expect(splash.querySelectorAll('.logo.animate circle')).toHaveLength(5);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(await screen.findByText('board screen')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('FR-ACC-007, NFR-UI-014, NFR-REL-002: Me is the profile; Settings holds the rest, the version last', () => {
  it('shows the profile on Me and, behind the gear, account, language, sign out and the version in this order', async () => {
    window.history.replaceState(null, '', '/me');
    renderApp();
    expect(await screen.findByText('profile section')).toBeTruthy();
    expect(screen.queryByText('account section')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Language' })).toBeNull();
    await openSettings();
    expect(screen.queryByText('profile section')).toBeNull();
    const order = [screen.getByText('account section'), screen.getByRole('combobox', { name: 'Language' }), screen.getByRole('button', { name: 'Sign out' }), screen.getByText(`Version ${VERSION}`)];
    for (let i = 1; i < order.length; i++) {
      expect((order[i - 1] as Node).compareDocumentPosition(order[i] as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Back to Me.
    fireEvent.click(screen.getByRole('button', { name: 'Back to Me' }));
    expect(await screen.findByText('profile section')).toBeTruthy();
  });
});

describe('NFR-REL-002: the version links to its source', () => {
  it('opens the commit it was built from in the public repository', async () => {
    window.history.replaceState(null, '', '/me');
    renderApp();
    await openSettings();
    const link = await screen.findByRole('link', { name: `Version ${VERSION}: show the source code of this version` });
    expect(link.getAttribute('href')).toBe('https://github.com/cedricjansen/leseringe/commit/abcdef0');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('NFR-I18N-002: German and English, switchable', () => {
  it('follows the device language at first', async () => {
    renderApp(ALL, ['de-DE', 'en']);
    expect(await screen.findByRole('button', { name: 'Aktivität' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('de');
  });

  it('switches language on the Me screen and remembers the choice', async () => {
    window.history.replaceState(null, '', '/me');
    const first = renderApp();
    await openSettings();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Language' }), { target: { value: 'de' } });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Einstellungen');
    expect((screen.getByRole('combobox', { name: 'Sprache' }) as HTMLSelectElement).value).toBe('de');
    // A small flag shows the choice.
    expect(document.querySelector('.language-picker img')?.getAttribute('src')).toBe('/flags/de.svg');
    first.unmount();
    renderApp(ALL, ['en-US']);
    expect(await screen.findByRole('heading', { name: 'Ich' })).toBeTruthy();
  });
});

describe('FR-AUTH-002: nobody sees the app without signing in', () => {
  const withSignIn: WebRegistry = [
    ...registry,
    { name: 'auth', screens: [], signIn: ({ invitation, onSignedIn }) => <button onClick={() => onSignedIn({ ...ANNA, language: 'de' })}>sign in here {String(invitation)}</button> },
  ];

  it('shows the sign-in screen without tabs, then the app with the account\'s language', async () => {
    const saved: string[] = [];
    render(
      <App
        registry={withSignIn}
        catalog={catalog}
        version={VERSION}
        splashMs={0}
        preferredLanguages={['en']}
        loadInfo={async () => ({ version: VERSION, modules: [...ALL, 'auth'] })}
        loadSession={async () => ({ user: null })}
        saveLanguage={async (l) => void saved.push(l)}
      />,
    );
    const button = await screen.findByText('sign in here null');
    expect(screen.queryByText('board screen')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Aktivität' })).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('saves a language switch with the account (NFR-I18N-002)', async () => {
    const saved: string[] = [];
    window.history.replaceState(null, '', '/me');
    render(
      <App
        registry={withSignIn}
        catalog={catalog}
        version={VERSION}
        splashMs={0}
        preferredLanguages={['en']}
        loadInfo={async () => ({ version: VERSION, modules: [...ALL, 'auth'] })}
        loadSession={async () => ({ user: { ...ANNA, language: 'de' } })}
        saveLanguage={async (l) => void saved.push(l)}
      />,
    );
    expect(await screen.findByRole('heading', { name: 'Ich' })).toBeTruthy();
    await openSettings('Einstellungen');
    fireEvent.change(screen.getByRole('combobox', { name: 'Sprache' }), { target: { value: 'en' } });
    expect(saved).toEqual(['en']);
  });
});

describe('NFR-UI-008: screens below the tab level', () => {
  it('show a navigation bar with a back button and title, and the tab title steps back meanwhile', async () => {
    window.history.replaceState(null, '', '/group');
    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'open member' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ben' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Group' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Group' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Group' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back to Group' })).toBeNull();
  });
});

/** A status row that reports a fixed state, as the books module does after loading. */
const withStatus = (state: StatusState): WebRegistry =>
  registry.map((m) =>
    m.name === 'books'
      ? {
          ...m,
          statusBar: ({ onState }: StatusBarProps) => {
            onState?.(state);
            return state === 'reading' ? <button type="button">reading row</button> : null;
          },
        }
      : m,
  );

describe('FR-STATUS-002: "Reading now" is attached to the tab bar', () => {
  it('folds the bar to the current tab while a book is read; tapping that tab opens it again', async () => {
    const { container } = renderApp(ALL, ['en-GB'], withStatus('reading'));
    await screen.findByText('board screen');
    const app = container.querySelector('.app') as HTMLElement;
    expect(app.classList.contains('with-status')).toBe(true);
    const main = document.getElementById('main') as HTMLElement;
    main.scrollTop = 300;
    fireEvent.scroll(main);
    expect(app.classList.contains('collapsed')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Activity' }));
    expect(app.classList.contains('collapsed')).toBe(false);
    expect(screen.getByText('board screen')).toBeTruthy();
  });
});

describe('FR-STATUS-003: nothing being read', () => {
  it('shows no floating row and marks Add with a dot that says to pick the next book', async () => {
    const { container } = renderApp(ALL, ['en-GB'], withStatus('idle'));
    await screen.findByText('board screen');
    const app = container.querySelector('.app') as HTMLElement;
    expect(app.classList.contains('with-status')).toBe(false);
    expect(screen.queryByText('reading row')).toBeNull();
    const add = screen.getByRole('button', { name: 'Add, pick your next book' });
    expect(add.classList.contains('next-dot')).toBe(true);
  });

  it('shows no dot while a book is read', async () => {
    renderApp(ALL, ['en-GB'], withStatus('reading'));
    await screen.findByText('board screen');
    expect(screen.getByRole('button', { name: 'Add' }).classList.contains('next-dot')).toBe(false);
  });
});

/** FR-PAGE-001: a book's page as the books module offers it, naming what it shows. */
function TestBookPage({ book, back }: BookPageProps) {
  return (
    <>
      <NavBar back={back} title={'bookId' in book ? `book ${book.bookId}` : book.title} />
      <p>{'bookId' in book ? 'by entry' : `by name, ISBN ${book.isbn ?? 'none'}`}</p>
    </>
  );
}
const BOOK = '0f1e2d3c-4b5a-4968-8776-655443322110';
const withBookPage: WebRegistry = registry.map((m) => (m.name === 'groups' ? { ...m, bookPage: TestBookPage } : m));

describe('FR-PAGE-001: a book\'s page opens over the current tab, with an address of its own', () => {
  it('shows over the tab, keeps the screen beneath as it was, and Back returns to it', async () => {
    window.history.replaceState(null, '', '/group');
    renderApp(ALL, ['en-GB'], withBookPage);
    fireEvent.click(await screen.findByRole('button', { name: 'open member' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ben' })).toBeTruthy();

    act(() => openBook({ bookId: BOOK }));
    expect(window.location.pathname).toBe(`/group/book/${BOOK}`);
    expect(screen.getByRole('heading', { level: 1, name: `book ${BOOK}` })).toBeTruthy();
    // Only the page's own bar shows; the member page beneath waits.
    expect(screen.queryByRole('button', { name: 'Back to Group' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: 'Ben' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back to Group' }));
    // jsdom's history.back() is asynchronous; the popstate brings the member page back.
    expect(await screen.findByRole('heading', { level: 1, name: 'Ben' })).toBeTruthy();
    expect(window.location.pathname).toBe('/group');
  });

  it('opens from a shared address; Back then leads to the tab itself', async () => {
    window.history.replaceState(null, '', `/activity/book/${BOOK}`);
    renderApp(ALL, ['en-GB'], withBookPage);
    expect(await screen.findByText('by entry')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Activity' }));
    expect(await screen.findByText('board screen')).toBeTruthy();
    expect(window.location.pathname).toBe('/activity');
  });

  it('names a search result\'s book by title, author and ISBN', async () => {
    window.history.replaceState(null, '', bookAddress('add', { title: 'Momo', author: 'Michael Ende', isbn: '9783522202107', coverUrl: null }));
    renderApp(ALL, ['en-GB'], withBookPage);
    expect(await screen.findByText('by name, ISBN 9783522202107')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Momo' })).toBeTruthy();
  });

  it('tapping the current tab closes the page', async () => {
    window.history.replaceState(null, '', `/activity/book/${BOOK}`);
    renderApp(ALL, ['en-GB'], withBookPage);
    await screen.findByText('by entry');
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Activity/ }));
    expect(await screen.findByText('board screen')).toBeTruthy();
    expect(screen.queryByText('by entry')).toBeNull();
  });

  it('a broken address is no book page', () => {
    expect(bookFromLocation('/activity/book/not-an-id', '')).toBeNull();
    expect(bookFromLocation('/activity/book', '')).toBeNull();
    expect(bookFromLocation(`/activity/book/${BOOK}/x`, '')).toBeNull();
    expect(bookFromLocation('/activity', '?title=x')).toBeNull();
  });
});

describe('NFR-UI-008: a long name of the screen behind', () => {
  it('shows as "Back", while screen readers still hear the whole name', async () => {
    window.history.replaceState(null, '', '/me');
    render(
      <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
        <NavBar back={{ label: 'The Brief Wondrous Life of Oscar Wao', onClick: () => undefined }} title="Ben" />
      </I18nContext.Provider>,
    );
    const back = screen.getByRole('button', { name: 'Back to The Brief Wondrous Life of Oscar Wao' });
    expect(back.textContent).toBe('Back');
  });
});
