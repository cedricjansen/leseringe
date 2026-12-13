import { useI18n } from './i18n.ts';

/**
 * NFR-I18N-002: the language as a small flag, as in many apps. It is a native select under the
 * flag, so the iPhone shows its own picker wheel and screen readers a normal list.
 */
export function LanguagePicker({ className }: { readonly className?: string }) {
  const { t, language, languages, setLanguage } = useI18n();
  const current = languages.find((l) => l.code === language);
  return (
    <label className={className ? `language-picker ${className}` : 'language-picker'}>
      <img className="flag" src={`/flags/${current?.flag ?? language}.svg`} alt="" width="22" height="15" />
      <span aria-hidden="true">{current?.name}</span>
      <svg aria-hidden="true" className="chevron" viewBox="0 0 12 12">
        <path d="M3 4.5l3 3 3-3" />
      </svg>
      <select aria-label={t('me.language')} value={language} onChange={(e) => setLanguage(e.target.value)}>
        {languages.map(({ code, name }) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
