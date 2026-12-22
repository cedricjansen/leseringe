import { useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { useMePages, useSession } from '../../core/session.ts';
import { CODE_LENGTH, CodeInput } from './CodeInput.tsx';
import { formatWait, useWait } from './wait.ts';

const ERRORS: Readonly<Record<string, string>> = {
  same_email: 'auth.account.emailSame',
  sign_in_again: 'auth.account.emailSignInAgain',
  invalid_code: 'auth.error.invalidCode',
  invalid_input: 'auth.error.invalidInput',
};

/** FR-ACC-008: a new email address, confirmed by a code sent to it. Until then the old one stays. */
export function EmailPage({ current }: { readonly current: string }) {
  const { t } = useI18n();
  const pages = useMePages();
  const { signedOut } = useSession();
  const { waitSeconds, startWait } = useWait();
  const [step, setStep] = useState<'address' | 'code' | 'done'>('address');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Asks the server; returns the answer, or undefined once the reason it refused is shown. */
  async function ask<T>(path: string, body: unknown): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await api<T & { retryAfter?: number }>('POST', path, body).catch(() => null);
    setBusy(false);
    if (result?.ok) return result.data;
    const reason = result?.data.error;
    if (reason === 'wait') {
      // A code was sent a moment ago and still works.
      startWait(result?.data.retryAfter);
      setStep('code');
    } else if (result?.status === 429) setError('auth.error.tooMany');
    else setError((reason && ERRORS[reason]) ?? 'auth.error.generic');
    if (reason === 'invalid_code') setCode('');
    return undefined;
  }

  async function sendCode(again: boolean) {
    const sent = await ask<{ retryAfter?: number }>('auth/email/code', { email });
    if (!sent) return;
    startWait(sent.retryAfter);
    setCode('');
    setStep('code');
    if (again) setNotice('auth.resent');
  }
  async function confirm(value: string) {
    const changed = await ask<{ email: string }>('auth/email', { email, code: value });
    if (!changed) return;
    setEmail(changed.email);
    setStep('done');
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === 'address' && email.trim()) void sendCode(false);
    else if (step === 'code' && code.length === CODE_LENGTH) void confirm(code);
  }
  // The server wants a fresh sign-in first, as before deleting the account.
  async function signInAgain() {
    setBusy(true);
    const result = await api('POST', 'auth/sign-out', {}).catch(() => null);
    setBusy(false);
    if (result?.ok || result?.status === 401) signedOut();
    else setError('auth.error.generic');
  }

  return (
    <div className="settings">
      <NavBar back={{ label: t('me.settings'), onClick: pages.close }} title={t('auth.account.changeEmail')} />
      {step === 'done' ? (
        <p role="status">{t('auth.account.emailChanged', { email })}</p>
      ) : (
        <form onSubmit={submit} noValidate>
          {step === 'address' ? (
            <>
              <p className="section-footer own-address">{t('auth.account.emailNow', { email: current })}</p>
              <input
                className="field"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-label={t('auth.account.newEmail')}
                placeholder={t('auth.account.newEmail')}
                value={email}
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" className="primary" disabled={busy || !email.trim()}>
                {t('auth.sendCode')}
              </button>
              <p className="section-footer">{t('auth.account.emailHelp')}</p>
            </>
          ) : (
            <>
              <p className="section-footer own-address">{t('auth.codeText', { email: email.trim() })}</p>
              <CodeInput value={code} onChange={setCode} onComplete={(value) => !busy && void confirm(value)} disabled={busy} />
              <button type="submit" className="primary" disabled={busy || code.length < CODE_LENGTH}>
                {t('auth.account.changeEmail')}
              </button>
              <button type="button" className="link own" disabled={busy || waitSeconds > 0} onClick={() => void sendCode(true)}>
                {waitSeconds > 0 ? t('auth.resendIn', { time: formatWait(waitSeconds) }) : t('auth.resend')}
              </button>
              <button
                type="button"
                className="link own"
                disabled={busy}
                onClick={() => {
                  setStep('address');
                  setCode('');
                  setError(null);
                  setNotice(null);
                  startWait(0);
                }}
              >
                {t('auth.account.emailOther')}
              </button>
              <p className="section-footer">{t('auth.account.emailNoCode')}</p>
            </>
          )}
        </form>
      )}
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
      {error === ERRORS['sign_in_again'] && (
        <button type="button" className="link" disabled={busy} onClick={() => void signInAgain()}>
          {t('auth.account.signInAgain')}
        </button>
      )}
      <div role="status" className="sub">
        {notice ? t(notice) : null}
      </div>
    </div>
  );
}
