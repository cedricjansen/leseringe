import { useState, type FormEvent, type ReactNode } from 'react';
import { api, type ApiResult, type User } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { LanguagePicker } from '../../core/LanguagePicker.tsx';
import { Logo } from '../../core/Logo.tsx';
import { CodeInput } from './CodeInput.tsx';
import type { SignInProps } from '../../core/module.ts';

type Step = 'signIn' | 'signUp' | 'code' | 'forgot' | 'reset';
const MIN_PASSWORD = 12;

/** The message key for an answer the server refused. */
function errorKey(result: ApiResult<unknown>): string {
  if (result.status === 429) return 'auth.error.tooMany';
  switch (result.data.error) {
    case 'invalid_credentials':
      return 'auth.error.invalidCredentials';
    case 'invalid_code':
      return 'auth.error.invalidCode';
    case 'invalid_input':
      return 'auth.error.invalidInput';
    case 'sign_up_closed':
      return 'auth.error.closed';
    default:
      return 'auth.error.generic';
  }
}

/**
 * Sign-in, sign-up with an emailed code, and password reset (FR-AUTH-001, -002, -007), as in the
 * mockup. The name and password typed for sign-up stay in the page until the code is confirmed;
 * only then does the server create the account.
 */
export function AuthScreen({ signUp, onSignedIn }: SignInProps) {
  const { t, language } = useI18n();
  const [step, setStep] = useState<Step>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (next: Step) => {
    setError(null);
    setNotice(null);
    setCode('');
    if (next === 'signIn' || next === 'signUp' || next === 'forgot') setPassword('');
    setStep(next);
  };

  /** Sends a request; on success runs then(), otherwise shows the reason. */
  async function send<T>(method: 'POST', path: string, body: unknown, then: (data: T) => void) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<T>(method, path, body);
      if (result.ok) then(result.data);
      else {
        setError(errorKey(result));
        // A wrong code is cleared, so the next one can be typed or pasted straight away.
        if (result.data.error === 'invalid_code') setCode('');
      }
    } catch {
      setError('auth.error.generic');
    } finally {
      setBusy(false);
    }
  }

  const signedIn = (data: { user: User }) => onSignedIn(data.user);
  const tooShort = () => {
    if (password.length >= MIN_PASSWORD) return false;
    setError('auth.error.passwordTooShort');
    return true;
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    switch (step) {
      case 'signIn':
        void send('POST', 'auth/sign-in', { email, password }, signedIn);
        break;
      case 'signUp':
        if (tooShort()) return;
        void send('POST', 'auth/sign-up/code', { email, language }, () => go('code'));
        break;
      case 'code':
        createAccount(code);
        break;
      case 'forgot':
        void send('POST', 'auth/reset/code', { email, language }, () => go('reset'));
        break;
      case 'reset':
        if (tooShort()) return;
        void send('POST', 'auth/reset', { email, code, password }, signedIn);
        break;
    }
  }

  const createAccount = (value: string) =>
    void send('POST', 'auth/sign-up', { email, code: value, displayName, password, language }, signedIn);

  const resend = () =>
    void send('POST', step === 'code' ? 'auth/sign-up/code' : 'auth/reset/code', { email, language }, () => setNotice('auth.resent'));

  const field = (props: {
    id: string;
    label: string;
    value: string;
    set: (v: string) => void;
    type?: string;
    autoComplete: string;
    inputMode?: 'numeric' | 'email';
    maxLength?: number;
  }) => (
    <input
      key={props.id}
      id={props.id}
      name={props.id}
      className="field"
      aria-label={props.label}
      placeholder={props.label}
      type={props.type ?? 'text'}
      value={props.value}
      onChange={(e) => props.set(e.target.value)}
      autoComplete={props.autoComplete}
      inputMode={props.inputMode}
      maxLength={props.maxLength}
      required
      autoCapitalize={props.type === 'email' || props.type === 'password' ? 'none' : undefined}
      autoCorrect="off"
      spellCheck={false}
    />
  );
  const emailField = field({ id: 'email', label: t('auth.email'), value: email, set: setEmail, type: 'email', autoComplete: 'username', inputMode: 'email', maxLength: 254 });
  const codeField = (onComplete: (value: string) => void) => (
    <CodeInput value={code} onChange={setCode} onComplete={(value) => !busy && onComplete(value)} disabled={busy} />
  );
  const newPasswordField = field({ id: 'password', label: t('auth.newPassword'), value: password, set: setPassword, type: 'password', autoComplete: 'new-password', maxLength: 128 });
  const button = (label: string) => (
    <button type="submit" className="primary" disabled={busy}>
      {label}
    </button>
  );
  const link = (label: string, onClick: () => void) => (
    <button type="button" className="link" onClick={onClick}>
      {label}
    </button>
  );

  let heading: string;
  let intro: string | null = null;
  let body: ReactNode;
  switch (step) {
    case 'signIn':
      heading = t('auth.signIn');
      body = (
        <>
          {emailField}
          {field({ id: 'password', label: t('auth.password'), value: password, set: setPassword, type: 'password', autoComplete: 'current-password', maxLength: 128 })}
          {button(t('auth.signIn'))}
          {link(t('auth.forgot'), () => go('forgot'))}
          {signUp ? link(t('auth.signUpLink'), () => go('signUp')) : <p className="sub hint">{t('auth.noAccount')}</p>}
        </>
      );
      break;
    case 'signUp':
      heading = t('auth.createAccount');
      body = (
        <>
          {field({ id: 'name', label: t('auth.displayName'), value: displayName, set: setDisplayName, autoComplete: 'nickname', maxLength: 40 })}
          {emailField}
          {newPasswordField}
          {button(t('auth.continue'))}
          {link(t('auth.haveAccount'), () => go('signIn'))}
        </>
      );
      break;
    case 'code':
      heading = t('auth.checkEmail');
      intro = t('auth.codeText', { email });
      body = (
        <>
          {codeField(createAccount)}
          {button(t('auth.createAccount'))}
          {link(t('auth.resend'), resend)}
          {link(`‹ ${t('auth.back')}`, () => go('signUp'))}
        </>
      );
      break;
    case 'forgot':
      heading = t('auth.reset');
      intro = t('auth.resetText');
      body = (
        <>
          {emailField}
          {button(t('auth.sendCode'))}
          {link(`‹ ${t('auth.back')}`, () => go('signIn'))}
        </>
      );
      break;
    case 'reset':
      heading = t('auth.reset');
      intro = t('auth.codeText', { email });
      body = (
        <>
          {codeField(() => document.getElementById('password')?.focus())}
          {newPasswordField}
          {button(t('auth.saveAndSignIn'))}
          {link(t('auth.resend'), resend)}
          {link(`‹ ${t('auth.back')}`, () => go('forgot'))}
        </>
      );
      break;
  }

  return (
    <div className="auth enter" key={step}>
      <Logo animate label={t('app.name')} />
      <h1>{heading}</h1>
      {intro && <p className="sub intro">{intro}</p>}
      <form onSubmit={submit} noValidate>
        {body}
      </form>
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
      <div role="status" className="sub">
        {notice ? t(notice) : null}
      </div>
      <LanguagePicker className="auth-language" />
    </div>
  );
}
