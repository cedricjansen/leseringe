import type { ComponentType } from 'react';
import { useI18n } from './i18n.ts';

/** NFR-I18N-002, NFR-REL-002: the shell's part of the Me screen: language and version. */
export function MeScreen({ sections, version }: { readonly sections: readonly ComponentType[]; readonly version: string }) {
  const { t, language, languages, setLanguage } = useI18n();
  return (
    <>
      {sections.map((Section, index) => (
        <Section key={index} />
      ))}
      <h2 id="language-heading">{t('me.language')}</h2>
      <div className="segmented" role="radiogroup" aria-labelledby="language-heading">
        {languages.map(({ code, name }) => (
          <button
            key={code}
            type="button"
            role="radio"
            lang={code}
            aria-checked={code === language}
            className={code === language ? 'on' : undefined}
            onClick={() => setLanguage(code)}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="sub version">{t('me.version', { version })}</p>
    </>
  );
}
