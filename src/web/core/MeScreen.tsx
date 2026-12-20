import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useI18n } from './i18n.ts';
import { GearGlyph, RowIcon } from './icons.tsx';
import { LanguagePicker } from './LanguagePicker.tsx';
import { NavBar } from './NavBar.tsx';
import { ThemeSwitch } from './ThemeSwitch.tsx';
import { MePagesContext, useMePages } from './session.ts';
import { transition } from './transition.ts';

/** The commit a version was built from, in the public repository (NFR-REL-001: x.y.z-hash). */
export function commitUrl(repository: string, version: string): string {
  const hash = /-([0-9a-f]{7,40})$/.exec(version)?.[1];
  return hash ? `${repository}/commit/${hash}` : repository;
}

interface SettingsProps {
  readonly sections: readonly ComponentType[];
  readonly end: readonly ComponentType[];
  readonly version: string;
  readonly repository: string;
}

/**
 * FR-ACC-007: the Me screen is the profile overview (the modules' Me sections); everything to
 * set up is on a Settings screen behind the gear at the top. Pages opened from either slide in
 * over it and go back one at a time, as on the iPhone.
 */
export function MeScreen({ sections, settings }: { readonly sections: readonly ComponentType[]; readonly settings: SettingsProps }) {
  const { t } = useI18n();
  const [stack, setStack] = useState<readonly ReactNode[]>([]);
  const pages = useMemo(
    () => ({
      open: (next: ReactNode) => transition('forward', () => setStack((s) => [...s, next])),
      close: () => transition('back', () => setStack((s) => s.slice(0, -1))),
    }),
    [],
  );
  const page = stack.at(-1);
  if (page) return <MePagesContext.Provider value={pages}>{page}</MePagesContext.Provider>;
  return (
    <MePagesContext.Provider value={pages}>
      <div className="screen-actions">
        <button type="button" className="nav-action glass round" aria-label={t('me.settings')} onClick={() => pages.open(<SettingsPage {...settings} />)}>
          <GearGlyph size={20} />
        </button>
      </div>
      {sections.map((Section, index) => (
        <Section key={index} />
      ))}
    </MePagesContext.Provider>
  );
}

/** FR-ACC-007, NFR-UI-014, NFR-UI-015, NFR-I18N-002, NFR-REL-002: account, notifications, appearance and language, then the destructive actions, and the version. */
function SettingsPage({ sections, end, version, repository }: SettingsProps) {
  const { t } = useI18n();
  const pages = useMePages();
  return (
    <div className="settings">
      <NavBar back={{ label: t('tab.me'), onClick: pages.close }} title={t('me.settings')} />
      {sections.map((Section, index) => (
        <Section key={index} />
      ))}
      {/* NFR-UI-015: the three choices side by side, the width of the list. */}
      <p className="section-title">{t('me.appearance')}</p>
      <div className="list">
        <div className="row theme-row">
          <ThemeSwitch />
        </div>
      </div>
      <div className="list">
        <div className="row">
          <RowIcon name="language" />
          <span className="grow">{t('me.language')}</span>
          <LanguagePicker />
        </div>
      </div>
      {end.map((Section, index) => (
        <Section key={index} />
      ))}
      <p className="sub version">
        <a href={commitUrl(repository, version)} target="_blank" rel="noopener noreferrer" aria-label={t('me.versionLink', { version })}>
          {t('me.version', { version })}
        </a>
      </p>
    </div>
  );
}
