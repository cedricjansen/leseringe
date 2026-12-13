import { useEffect, useState } from 'react';
import type { AppInfo } from './core/api.ts';
import { enabledScreens, type WebRegistry } from './core/module.ts';

export interface AppProps {
  readonly registry: WebRegistry;
  readonly loadInfo: () => Promise<AppInfo>;
}

/** Minimal shell. Tabs, theme, language files and PWA follow in T05. */
export function App({ registry, loadInfo }: AppProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let active = true;
    loadInfo()
      .then((loaded) => {
        if (active) setInfo(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [loadInfo]);

  const screens = info ? enabledScreens(registry, info.modules) : [];

  return (
    <main>
      <h1>Olympic Reading</h1>
      <nav aria-label="screens">
        {screens.map((screen) => (
          <section key={screen.id} data-screen={screen.id}>
            <screen.component />
          </section>
        ))}
      </nav>
    </main>
  );
}
