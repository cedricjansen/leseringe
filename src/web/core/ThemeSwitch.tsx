import { useState } from 'react';
import { useI18n } from './i18n.ts';
import { loadTheme, setTheme, THEMES, type Theme } from './theme.ts';

/** NFR-UI-015: Light · Auto · Dark, Auto in the middle following the device. */
export function ThemeSwitch() {
  const { t } = useI18n();
  const [theme, setChosen] = useState<Theme>(loadTheme);
  const choose = (next: Theme) => {
    setChosen(next);
    setTheme(next);
  };
  return (
    <div className="segmented theme-switch" role="radiogroup" aria-label={t('me.appearance')}>
      {THEMES.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={theme === option}
          className={theme === option ? 'on' : undefined}
          title={option === 'auto' ? t('me.theme.autoHint') : undefined}
          onClick={() => choose(option)}
        >
          {t(`me.theme.${option}`)}
        </button>
      ))}
    </div>
  );
}
