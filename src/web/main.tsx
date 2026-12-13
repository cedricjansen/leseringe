import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { fetchInfo, fetchSession } from './core/api.ts';
import { catalog } from './core/catalog.ts';
import { captureInvitation, captureReturn } from './core/invitation.ts';
import { watchForUpdates } from './core/update.ts';
import { webRegistry } from './registry.ts';
import './styles.css';

document.documentElement.dataset['appVersion'] = __APP_VERSION__;
// Before the app reads the address: /join#<token> becomes /group.
captureInvitation();
captureReturn();

watchForUpdates({
  current: __APP_VERSION__,
  fetchVersion: async () => (await fetchInfo()).version,
  reload: () => window.location.reload(),
});

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <App registry={webRegistry} catalog={catalog} loadInfo={fetchInfo} loadSession={fetchSession} version={__APP_VERSION__} />
  </StrictMode>,
);
