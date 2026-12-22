import { Component, useState, type ReactNode } from 'react';
import { fetchInfo } from './api.ts';
import { useI18n } from './i18n.ts';

/**
 * NFR-UX-004: a screen that cannot be shown says so and offers a way on, instead of taking the
 * whole app with it. It happens when a part loaded later (the map) is not reachable: offline, or
 * replaced by a new release while the app was open.
 */
export class ScreenBoundary extends Component<{ readonly children: ReactNode }, { readonly broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    return this.state.broken ? <BrokenScreen /> : this.props.children;
  }
}

function BrokenScreen() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  // Reloading without a connection would leave the app for the browser's error page.
  const again = async () => {
    setBusy(true);
    try {
      await fetchInfo();
      window.location.reload();
    } catch {
      setBusy(false);
    }
  };
  return (
    <div className="empty-state" role="alert">
      <p className="sub">{t('app.broken')}</p>
      <button type="button" className="nav-action glass" disabled={busy} onClick={() => void again()}>
        {t('app.retry')}
      </button>
    </div>
  );
}
