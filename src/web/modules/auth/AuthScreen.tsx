import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type ApiResult, type User } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { clearInvitation, clearReturnedError, peekReturnedError, type InvitationPreview } from '../../core/invitation.ts';
import { LanguagePicker } from '../../core/LanguagePicker.tsx';
import { Logo } from '../../core/Logo.tsx';
import { CodeInput } from './CodeInput.tsx';
import { GoogleLogo } from './GoogleLogo.tsx';
import { addPasskey, passkeysSupported, signInWithPasskey } from './passkey.ts';
import { directionBetween, transition } from '../../core/transition.ts';
import { MIN_PASSWORD, NewPassword, newPasswordReady } from './NewPassword.tsx';
import type { SignInProps } from '../../core/module.ts';

type Step = 'signIn' | 'signUp' | 'details' | 'code' | 'passkey' | 'forgot' | 'reset';
/** How deep each step is: deeper steps slide in from the right, going back slides out. */
const DEPTH: Readonly<Record<Step, number>> = { signIn: 0, signUp: 1, forgot: 1, details: 2, reset: 2, code: 3, passkey: 4 };

/** How a new account signs in: a password, or a passkey made right after (FR-AUTH-008). */
type Method = 'password' | 'passkey';

/** The message for a failed return from Google; none when the person cancelled there. */
export function googleErrorKey(error: string | null): string | null {
  switch (error) {
    case null:
    case 'access_denied':
      return null;
    case 'signup_disabled':
      return 'auth.error.googleNoAccount';
    case 'invitation_invalid':
      return 'auth.error.invitation';
    default:
      return 'auth.error.google';
  }
}

/** The answer to a request for a code. */
interface Sent {
  readonly retryAfter?: number;
}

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
export function AuthScreen({ invitation, google, onSignedIn }: SignInProps) {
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
  const [repeat, setRepeat] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<Method>('password');
  // FR-AUTH-004: a failed sign-in with Google comes back with a reason, shown once.
  const [error, setError] = useState<string | null>(() => googleErrorKey(peekReturnedError()));
  useEffect(() => clearReturnedError(), []);
  // The account made just now, while its passkey is being set up.
  const [newUser, setNewUser] = useState<User | null>(null);
  const passkeys = passkeysSupported();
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
      if (next === 'signIn' || next === 'signUp' || next === 'forgot' || next === 'details') {
        setPassword('');
        setRepeat('');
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
  // FR-AUTH-012: the button waits as well; Enter in a field must not get past it.
  const notReady = () => {
    if (newPasswordReady(password, repeat)) return false;
    tooShort();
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
      case 'passkey':
        break;
      case 'details':
        if (method === 'password' && notReady()) return;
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
        if (notReady()) return;
        void send('POST', 'auth/reset', { email, code, password }, signedIn);
        break;
    }
  }

  const createAccount = (value: string) =>
    void send(
      'POST',
      'auth/sign-up',
      { email, code: value, displayName, ...(method === 'password' ? { password } : {}), language, invitation },
      (data: { user: User }) => {
        // The server used the link: the new account is in the group.
        clearInvitation();
        if (method === 'password') signedIn(data);
        else void savePasskey(data.user);
      },
    );

  /** FR-AUTH-008: the new account's passkey; if it is not saved, the person can try again. */
  async function savePasskey(user: User) {
    setBusy(true);
    setError(null);
    const result = await addPasskey().catch(() => ({ ok: false as const, cancelled: false }));
    setBusy(false);
    if (result.ok) onSignedIn(user);
    else {
      setNewUser(user);
      if (step !== 'passkey') go('passkey');
    }
  }

  /** FR-AUTH-008: sign-in with Face ID; nothing to type. */
  async function signInPasskey() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await signInWithPasskey().catch(() => ({ ok: false as const, cancelled: false }));
    setBusy(false);
    if (result.ok) onSignedIn(result.value);
    else if (!result.cancelled) setError('auth.error.passkey');
  }

  /** FR-AUTH-004: on to Google; with a valid link a new account may be made (FR-AUTH-006). */
  async function goToGoogle() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await api<{ url: string }>('POST', 'auth/google', { language, ...(signUp && invitation ? { invitation } : {}) }).catch(() => null);
    if (result?.ok && result.data.url.startsWith('https://accounts.google.com/')) {
      window.location.assign(result.data.url);
      return;
    }
    setBusy(false);
    setError(result ? errorKey(result) : 'auth.error.generic');
  }

  const startSignUp = (next: Method) => {
    setMethod(next);
    go('details');
  };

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
  // FR-AUTH-012: a new password is typed twice; the button waits until both match.
  const newPasswordField = <NewPassword password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} />;
  const newPasswordReadyNow = newPasswordReady(password, repeat);
  const button = (label: string, ready = true) => (
    <button type="submit" className="primary" disabled={busy || !ready}>
      {label}
    </button>
  );
  const link = (label: string, onClick: () => void) => (
    <button type="button" className="link" onClick={onClick}>
      {label}
    </button>
  );
  // The other ways in, as in the mockup: Google (when offered) and a passkey (when supported).
  const others = (passkeyAction: () => void) =>
    google || passkeys ? (
      <>
        <p className="or">{t('auth.or')}</p>
        {google && (
          <button type="button" className="alt" onClick={() => void goToGoogle()} disabled={busy}>
            <GoogleLogo />
            {t('auth.google')}
          </button>
        )}
        {passkeys && (
          <button type="button" className="alt" onClick={passkeyAction} disabled={busy}>
            {t('auth.passkey')}
          </button>
        )}
      </>
    ) : null;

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
          {others(() => void signInPasskey())}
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
          <button type="button" className="primary" onClick={() => startSignUp('password')}>
            {t('auth.withEmail')}
          </button>
          {others(() => startSignUp('passkey'))}
          {link(t('auth.haveAccount'), () => go('signIn'))}
        </>
      );
      break;
    case 'details':
      heading = t('auth.createAccount');
      if (method === 'passkey') intro = t('auth.passkeyIntro');
      body = (
        <>
          {field({ id: 'name', label: t('auth.displayName'), value: displayName, set: setDisplayName, autoComplete: 'nickname', maxLength: 40 })}
          {emailField}
          {method === 'password' && newPasswordField}
          {button(t('auth.continue'), method !== 'password' || newPasswordReadyNow)}
          {link(`‹ ${t('auth.back')}`, () => go('signUp'))}
        </>
      );
      break;
    case 'passkey':
      heading = t('auth.passkeyTitle');
      intro = t('auth.passkeyFailed');
      body = (
        <>
          <button type="button" className="primary" disabled={busy || !newUser} onClick={() => newUser && void savePasskey(newUser)}>
            {t('auth.tryAgain')}
          </button>
          {link(t('auth.continueWithout'), () => newUser && onSignedIn(newUser))}
          <p className="sub hint">{t('auth.passkeyLater')}</p>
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
          {link(`‹ ${t('auth.back')}`, () => go('details'))}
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
          {button(t('auth.saveAndSignIn'), newPasswordReadyNow)}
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
