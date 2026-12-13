import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { fetchInfo } from './core/api.ts';
import { webRegistry } from './registry.ts';

document.documentElement.dataset['appVersion'] = __APP_VERSION__;

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <App registry={webRegistry} loadInfo={fetchInfo} />
  </StrictMode>,
);
