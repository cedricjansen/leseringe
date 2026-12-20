import { useState } from 'react';
import { useI18n } from './i18n.ts';
import { loadTheme, setTheme, THEMES, type Theme } from './theme.ts';

/** Sun for Light, a half-filled circle for Auto (the device decides), moon for Dark. */
const SYMBOLS: Record<Theme, string> = {
  light: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  auto: 'M21 12a9 9 0 11-18 0 9 9 0 0118 0zM12 3v18',
  dark: 'M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z',
};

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
          aria-label={t(`me.theme.${option}`)}
          className={theme === option ? 'on' : undefined}
          title={t(option === 'auto' ? 'me.theme.autoHint' : `me.theme.${option}`)}
          onClick={() => choose(option)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={SYMBOLS[option]} />
            {option === 'auto' && <path d="M12 3a9 9 0 010 18z" fill="currentColor" stroke="none" />}
          </svg>
        </button>
      ))}
    </div>
  );
}
