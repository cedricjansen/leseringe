// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';
import { catalog } from './core/catalog.ts';
import type { WebRegistry } from './core/module.ts';

const registry: WebRegistry = [
  { name: 'board', screens: [{ tab: 'activity', component: () => <p>board screen</p> }] },
  { name: 'map', screens: [{ tab: 'map', component: () => <p>map screen</p> }] },
  { name: 'books', screens: [{ tab: 'add', component: () => <p>add screen</p> }] },
  { name: 'groups', screens: [{ tab: 'group', component: () => <p>group screen</p> }] },
  { name: 'profile', screens: [], meSection: () => <p>profile section</p> },
];
const ALL = ['board', 'map', 'books', 'groups', 'profile'];
const VERSION = '1.2.0-abcdef0';

function renderApp(modules: string[] = ALL, languages: string[] = ['en-GB']) {
  return render(
    <App registry={registry} catalog={catalog} version={VERSION} splashMs={0} preferredLanguages={languages} loadInfo={async () => ({ version: VERSION, modules })} />,
  );
}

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

  it('offers to try again when the server cannot be reached', async () => {
    let fail = true;
    render(
      <App
        registry={registry}
        catalog={catalog}
        version={VERSION}
        splashMs={0}
        preferredLanguages={['en']}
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
    render(<App registry={registry} catalog={catalog} version={VERSION} splashMs={50} preferredLanguages={['en']} loadInfo={async () => ({ version: VERSION, modules: ALL })} />);
    const splash = screen.getByRole('status', { name: 'Loading…' });
    expect(splash.querySelectorAll('.logo.animate circle')).toHaveLength(5);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(await screen.findByText('board screen')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('NFR-REL-002: the version is shown at the bottom of the Me screen', () => {
  it('shows the built version below the module sections', async () => {
    window.history.replaceState(null, '', '/me');
    renderApp();
    const version = await screen.findByText(`Version ${VERSION}`);
    expect(screen.getByText('profile section').compareDocumentPosition(version) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    fireEvent.click(await screen.findByRole('radio', { name: 'Deutsch' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ich');
    expect(screen.getByRole('radio', { name: 'Deutsch' }).getAttribute('aria-checked')).toBe('true');
    first.unmount();
    renderApp(ALL, ['en-US']);
    expect(await screen.findByRole('heading', { name: 'Ich' })).toBeTruthy();
  });
});
