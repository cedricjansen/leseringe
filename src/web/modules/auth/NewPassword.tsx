import { useState } from 'react';
import { useI18n } from '../../core/i18n.ts';

/** The shortest password accepted (FR-AUTH-002); the server checks it as well. */
export const MIN_PASSWORD = 12;

/** FR-AUTH-012: whether a new password and its repetition may be sent. */
export const newPasswordReady = (password: string, repeat: string) => password.length >= MIN_PASSWORD && password === repeat;

/**
 * FR-AUTH-012: a mismatch is named while typing the repetition, but not while it is still the
 * start of the password (it is just not finished yet).
 */
export const repeatMismatch = (password: string, repeat: string) =>
  repeat.length > 0 && (repeat.length >= password.length ? repeat !== password : !password.startsWith(repeat));

function EyeIcon({ open }: { readonly open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.7" />
      {!open && <path d="M4 4l16 16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
}

/** A password field with its own show/hide button. */
function PasswordField(props: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly describedBy?: string;
  readonly invalid?: boolean;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <div className="password-field">
      <input
        id={props.id}
        name={props.id}
        className="field"
        type={shown ? 'text' : 'password'}
        aria-label={props.label}
        placeholder={props.label}
        aria-describedby={props.describedBy}
        aria-invalid={props.invalid || undefined}
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={128}
        required
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <button type="button" className="reveal" aria-label={t(shown ? 'auth.hidePassword' : 'auth.showPassword')} aria-pressed={shown} onClick={() => setShown(!shown)}>
        <EyeIcon open={!shown} />
      </button>
    </div>
  );
}

/**
 * FR-AUTH-012: choosing a new password (sign-up, reset, change): entered twice, each with
 * show/hide; the 12-character rule shown before typing and ticked when met; a mismatch named
 * under the second field. The form's button waits for `newPasswordReady`.
 */
export function NewPassword(props: {
  readonly id?: string;
  readonly password: string;
  readonly repeat: string;
  readonly onPassword: (value: string) => void;
  readonly onRepeat: (value: string) => void;
}) {
  const { t } = useI18n();
  const id = props.id ?? 'password';
  const long = props.password.length >= MIN_PASSWORD;
  const mismatch = repeatMismatch(props.password, props.repeat);
  return (
    <>
      <PasswordField id={id} label={t('auth.newPassword')} value={props.password} onChange={props.onPassword} describedBy={`${id}-rule`} />
      <p id={`${id}-rule`} className={`password-rule${long ? ' met' : ''}`}>
        <span aria-hidden="true">{long ? '✓' : '○'}</span> {t('auth.passwordRule')}
        <span className="visually-hidden">{long ? ` ${t('auth.ruleMet')}` : ''}</span>
      </p>
      <PasswordField id={`${id}-repeat`} label={t('auth.repeatPassword')} value={props.repeat} onChange={props.onRepeat} describedBy={`${id}-match`} invalid={mismatch} />
      <p id={`${id}-match`} className={`password-match${mismatch ? ' bad' : props.repeat ? ' good' : ''}`} aria-live="polite">
        {mismatch ? t('auth.passwordMismatch') : props.repeat && props.repeat === props.password ? `✓ ${t('auth.passwordsMatch')}` : ''}
      </p>
    </>
  );
}
