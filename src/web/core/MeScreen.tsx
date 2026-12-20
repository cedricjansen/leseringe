import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useI18n } from './i18n.ts';
import { LanguagePicker } from './LanguagePicker.tsx';
import { MePagesContext } from './session.ts';
import { RowIcon } from './icons.tsx';
import { transition } from './transition.ts';

/** The commit a version was built from, in the public repository (NFR-REL-001: x.y.z-hash). */
export function commitUrl(repository: string, version: string): string {
  const hash = /-([0-9a-f]{7,40})$/.exec(version)?.[1];
  return hash ? `${repository}/commit/${hash}` : repository;
}

/** NFR-I18N-002, NFR-REL-002: the shell's part of the Me screen: language and version. */
export function MeScreen({
  sections,
  version,
  repository,
}: {
  readonly sections: readonly ComponentType[];
  readonly version: string;
  readonly repository: string;
}) {
  const { t } = useI18n();
  // A settings page opened from a section slides in over the Me screen, as on the iPhone.
  const [page, setPage] = useState<ReactNode>(null);
  const pages = useMemo(
    () => ({
      open: (next: ReactNode) => transition('forward', () => setPage(next)),
      close: () => transition('back', () => setPage(null)),
    }),
    [],
  );
  if (page) return <MePagesContext.Provider value={pages}>{page}</MePagesContext.Provider>;
  return (
    <>
      <MePagesContext.Provider value={pages}>
        {sections.map((Section, index) => (
          <Section key={index} />
        ))}
      </MePagesContext.Provider>
      <div className="list">
        <div className="row">
          <RowIcon name="language" />
          <span className="grow">{t('me.language')}</span>
          <LanguagePicker />
        </div>
      </div>
      <p className="sub version">
        <a href={commitUrl(repository, version)} target="_blank" rel="noopener noreferrer" aria-label={t('me.versionLink', { version })}>
          {t('me.version', { version })}
        </a>
      </p>
    </>
  );
}
