import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type ApiResult, type User } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { clearInvitation, type InvitationPreview } from '../../core/invitation.ts';
import { LanguagePicker } from '../../core/LanguagePicker.tsx';
import { Logo } from '../../core/Logo.tsx';
import { CodeInput } from './CodeInput.tsx';
import { directionBetween, transition } from '../../core/transition.ts';
import type { SignInProps } from '../../core/module.ts';

type Step = 'signIn' | 'signUp' | 'code' | 'forgot' | 'reset';
/** How deep each step is: deeper steps slide in from the right, going back slides out. */
const DEPTH: Readonly<Record<Step, number>> = { signIn: 0, signUp: 1, forgot: 1, code: 2, reset: 2 };

/** The answer to a request for a code. */
interface Sent {
  readonly retryAfter?: number;
}
const MIN_PASSWORD = 12;

/** "1:45" for 105 seconds. */
export function formatWait(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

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
    case 'invitation_invalid':
      return 'auth.error.invitation';
    default:
      return 'auth.error.generic';
  }
}

/**
 * Sign-in, sign-up with an emailed code, and password reset (FR-AUTH-001, -002, -007), as in the
 * mockup. The name and password typed for sign-up stay in the page until the code is confirmed;
 * only then does the server create the account.
 */
export function AuthScreen({ invitation, onSignedIn }: SignInProps) {
  const { t, language } = useI18n();
  // With an invitation link, the page starts with creating the account.
  const [step, setStep] = useState<Step>(invitation ? 'signUp' : 'signIn');
  // What the link leads to; 'invalid' once the server says it has expired or was revoked.
  const [preview, setPreview] = useState<InvitationPreview | 'invalid' | null>(null);
  const signUp = invitation !== null && preview !== 'invalid';

  useEffect(() => {
    if (!invitation) return undefined;
    let current = true;
    void api<{ invitation: InvitationPreview }>('POST', 'groups/invitations/preview', { token: invitation }).then((result) => {
      if (!current) return;
      if (result.ok) setPreview(result.data.invitation);
      else if (result.status === 404) {
        setPreview('invalid');
        setStep('signIn');
      }
    });
    return () => {
      current = false;
    };
  }, [invitation]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // NFR-SEC-007: when the next code may be asked for, as the server says.
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const waitSeconds = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  useEffect(() => {
    if (waitUntil <= Date.now()) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waitUntil]);
  const startWait = (seconds: number | undefined) => {
    setNow(Date.now());
    setWaitUntil(Date.now() + (seconds ?? 0) * 1000);
  };

  const go = (next: Step) =>
    transition(directionBetween(DEPTH[step], DEPTH[next]), () => {
      setError(null);
      setNotice(null);
      setCode('');
      if (next === 'signIn' || next === 'signUp' || next === 'forgot') {
        setPassword('');
        setWaitUntil(0);
      }
      setStep(next);
    });

  /** Sends a request; on success runs then(), otherwise shows the reason. */
  async function send<T>(method: 'POST', path: string, body: unknown, then: (data: T) => void, onWait?: () => void) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<T>(method, path, body);
      if (result.ok) then(result.data);
      else if (result.data.error === 'wait' && typeof result.data.retryAfter === 'number') {
        // A code was sent a moment ago and still works: wait for it, or for the countdown.
        startWait(result.data.retryAfter);
        onWait?.();
      } else {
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
        void send<Sent>('POST', 'auth/sign-up/code', { email, language, invitation }, (data) => {
          go('code');
          startWait(data.retryAfter);
        }, () => go('code'));
        break;
      case 'code':
        createAccount(code);
        break;
      case 'forgot':
        void send<Sent>('POST', 'auth/reset/code', { email, language }, (data) => {
          go('reset');
          startWait(data.retryAfter);
        }, () => go('reset'));
        break;
      case 'reset':
        if (tooShort()) return;
        void send('POST', 'auth/reset', { email, code, password }, signedIn);
        break;
    }
  }

  const createAccount = (value: string) =>
    void send('POST', 'auth/sign-up', { email, code: value, displayName, password, language, invitation }, (data: { user: User }) => {
      // The server used the link: the new account is in the group.
      clearInvitation();
      signedIn(data);
    });

  const resend = () =>
    void send<Sent>('POST', step === 'code' ? 'auth/sign-up/code' : 'auth/reset/code', step === 'code' ? { email, language, invitation } : { email, language }, (data) => {
      setNotice('auth.resent');
      startWait(data.retryAfter);
    });
  const resendLink = () => (
    <button type="button" className="link" onClick={resend} disabled={busy || waitSeconds > 0}>
      {waitSeconds > 0 ? t('auth.resendIn', { time: formatWait(waitSeconds) }) : t('auth.resend')}
    </button>
  );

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
          {signUp ? link(t('auth.signUpLink'), () => go('signUp')) : <p className="sub hint">{t(preview === 'invalid' ? 'auth.invitationExpired' : 'auth.noAccount')}</p>}
        </>
      );
      break;
    case 'signUp':
      heading = preview && preview !== 'invalid' ? t('auth.invited') : t('auth.createAccount');
      if (preview && preview !== 'invalid') {
        intro = preview.groupName ? t('auth.joinGroup', { group: preview.groupName }) : t('auth.joinFirst');
      }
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
          {resendLink()}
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
          {resendLink()}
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
