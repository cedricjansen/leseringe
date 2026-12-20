import { Bone, Skeleton } from '../../core/Skeleton.tsx';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useMePages, useSession } from '../../core/session.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { RowIcon } from '../../core/icons.tsx';
import { addPasskey, passkeysSupported } from './passkey.ts';

/** What the account settings show, as the server gives it. */
interface Account {
  readonly email: string | null;
  readonly displayName: string;
  readonly password: boolean;
  readonly google: boolean;
  readonly passkeys: readonly { readonly id: string; readonly name: string | null; readonly createdAt: string }[];
}

const NAME_MAX = 40;
const MIN_PASSWORD = 12;

/** Loads the account; reload() fetches it again after a change. */
function useAccount(): { account: Account | null; reload: () => void } {
  const [account, setAccount] = useState<Account | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    void api<Account>('GET', 'auth/account').then((result) => {
      if (current && result.ok) setAccount(result.data);
    });
    return () => {
      current = false;
    };
  }, [version]);
  return { account, reload: () => setVersion((n) => n + 1) };
}

/** FR-ACC-002 to FR-ACC-005: the account part of the Me screen. */
export function AccountSection() {
  const { t } = useI18n();
  const { user, update, signedOut } = useSession();
  const pages = useMePages();
  // Loaded again whenever the section shows, e.g. after a passkey was added on its page.
  const { account } = useAccount();
  const [name, setName] = useState(user.displayName);
  // The name may also change elsewhere (the photo card at the top): the field follows.
  const [shownName, setShownName] = useState(user.displayName);
  if (shownName !== user.displayName) {
    setShownName(user.displayName);
    setName(user.displayName);
  }
  const [message, setMessage] = useState<{ key: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // FR-ACC-003: saved when the field is left; the new name shows everywhere at once.
  async function saveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === user.displayName) {
      setName(user.displayName);
      return;
    }
    setBusy(true);
    const result = await api<{ user: typeof user }>('PUT', 'auth/display-name', { displayName: trimmed });
    setBusy(false);
    if (result.ok) {
      update(result.data.user);
      setName(result.data.user.displayName);
      setMessage({ key: 'auth.account.saved', error: false });
    } else {
      setName(user.displayName);
      setMessage({ key: 'auth.account.nameInvalid', error: true });
    }
  }

  // FR-ACC-001: deleting the account, after asking. The server may want a fresh sign-in first,
  // or someone else as admin of groups that still have members, or another app admin.
  const { ask, dialog } = useConfirm();
  const [blocked, setBlocked] = useState<{ key: string; names?: string } | null>(null);
  async function deleteAccount() {
    setBlocked(null);
    if (!(await ask({ message: t('auth.account.deleteQuestion'), confirm: t('auth.account.delete'), danger: true }))) return;
    setBusy(true);
    const result = await api<{ status?: string; names?: string[] }>('POST', 'auth/delete-account', {}).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      signedOut();
      return;
    }
    const error = result?.data.error;
    if (error === 'sign_in_again') setBlocked({ key: 'auth.account.deleteSignInAgain' });
    else if (error === 'last_group_admin') setBlocked({ key: 'auth.account.deleteGroupAdmin', names: (result?.data.names ?? []).join(', ') });
    else if (error === 'last_app_admin') setBlocked({ key: 'auth.account.deleteAppAdmin' });
    else setBlocked({ key: 'auth.error.generic' });
  }

  // FR-ACC-002: the session ends on the server, then the sign-in screen shows.
  async function signOut() {
    setBusy(true);
    const result = await api('POST', 'auth/sign-out', {}).catch(() => null);
    setBusy(false);
    if (result?.ok || result?.status === 401) signedOut();
    else setMessage({ key: 'auth.error.generic', error: true });
  }

  const passkeyCount = account?.passkeys.length ?? 0;
  return (
    <>
      <p className="section-title">{t('auth.account.title')}</p>
      <div className="list">
        <label className="row">
          <RowIcon name="name" />
          <span>{t('auth.displayName')}</span>
          <input
            className="row-input"
            value={name}
            maxLength={NAME_MAX}
            enterKeyHint="done"
            autoComplete="nickname"
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void saveName()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        {!account && (
          <Skeleton>
            <div className="row">
              <Bone shape="short" />
              <span className="grow" />
              <Bone shape="title" />
            </div>
            <div className="row">
              <Bone shape="short" />
            </div>
          </Skeleton>
        )}
        {account?.email && (
          <div className="row">
            <RowIcon name="email" />
            <span className="row-label">{t('auth.email')}</span>
            <span className="row-value one end">{account.email}</span>
          </div>
        )}
        {account?.password && (
          <button type="button" className="row" onClick={() => pages.open(<PasswordPage />)}>
            <RowIcon name="password" />
            <span className="grow">{t('auth.password')}</span>
            <span className="chevron-right sub" aria-hidden="true">
              ›
            </span>
          </button>
        )}
        <button type="button" className="row" onClick={() => pages.open(<PasskeysPage />)}>
          <RowIcon name="passkeys" />
          <span className="grow">{t('auth.account.passkeys')}</span>
          <span className="row-value">{account ? String(passkeyCount) : ''}</span>
          <span className="chevron-right sub" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
      {message && (
        <p className={message.error ? 'error' : 'section-footer'} role={message.error ? 'alert' : 'status'}>
          {t(message.key)}
        </p>
      )}
      <div className="list sign-out">
        <button type="button" className="row danger" disabled={busy} onClick={() => void signOut()}>
          <RowIcon name="signOut" />
          {t('auth.account.signOut')}
        </button>
      </div>
      {account?.google && <p className="section-footer">{t('auth.account.googleLinked')}</p>}
      <div className="list delete-account">
        <button type="button" className="row danger" disabled={busy} onClick={() => void deleteAccount()}>
          <RowIcon name="delete" />
          {t('auth.account.delete')}
        </button>
      </div>
      {blocked && (
        <div className="saved" role="alert">
          <p className="error">{t(blocked.key, { names: blocked.names ?? '' })}</p>
          {blocked.key === 'auth.account.deleteSignInAgain' && (
            <button type="button" className="link" disabled={busy} onClick={() => void signOut()}>
              {t('auth.account.signInAgain')}
            </button>
          )}
        </div>
      )}
      {dialog}
    </>
  );
}

/** FR-ACC-004: the current password is needed; other devices are signed out. */
function PasswordPage() {
  const { t } = useI18n();
  const pages = useMePages();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (next.length < MIN_PASSWORD) {
      setError('auth.error.passwordTooShort');
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api('POST', 'auth/password', { currentPassword: current, newPassword: next }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      setDone(true);
      setCurrent('');
      setNext('');
    } else if (result?.status === 429) setError('auth.error.tooMany');
    else setError(result?.data.error === 'invalid_credentials' ? 'auth.account.wrongPassword' : 'auth.error.generic');
  }

  return (
    <div className="settings">
      <NavBar back={{ label: t('tab.me'), onClick: pages.close }} title={t('auth.account.changePassword')} />
      <form onSubmit={(e) => void submit(e)} noValidate>
        <input
          className="field"
          type="password"
          aria-label={t('auth.account.currentPassword')}
          placeholder={t('auth.account.currentPassword')}
          autoComplete="current-password"
          value={current}
          maxLength={128}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
        <input
          className="field"
          type="password"
          aria-label={t('auth.newPassword')}
          placeholder={t('auth.newPassword')}
          autoComplete="new-password"
          value={next}
          maxLength={128}
          onChange={(e) => setNext(e.target.value)}
          required
        />
        <button type="submit" className="primary" disabled={busy}>
          {t('auth.account.savePassword')}
        </button>
      </form>
      <p className="section-footer">{t('auth.account.passwordHelp')}</p>
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
      <div role="status" className="sub">
        {done ? t('auth.account.passwordChanged') : null}
      </div>
    </div>
  );
}

/** FR-ACC-005: see, add and remove passkeys; the last way to sign in stays. */
function PasskeysPage() {
  const { t, language } = useI18n();
  const { ask, dialog } = useConfirm();
  const pages = useMePages();
  const { account, reload } = useAccount();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const date = (iso: string) => new Date(iso).toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' });

  async function add() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await addPasskey().catch(() => ({ ok: false as const, cancelled: false }));
    setBusy(false);
    if (result.ok) {
      setNotice('auth.account.passkeyAdded');
      reload();
    } else if (!result.cancelled) setError('auth.account.passkeyNotAdded');
  }

  async function remove(id: string, name: string) {
    if (busy || !(await ask({ message: t('auth.account.confirmRemovePasskey', { name }), confirm: t('auth.account.remove'), danger: true }))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await api('DELETE', `auth/passkeys/${id}`);
    setBusy(false);
    if (result.ok) reload();
    else setError(result.data.error === 'last_method' ? 'auth.account.lastMethod' : 'auth.error.generic');
  }

  return (
    <div className="settings">
      {dialog}
      <NavBar back={{ label: t('tab.me'), onClick: pages.close }} title={t('auth.account.passkeys')} />
      <div className="list">
        {account?.passkeys.map((passkey) => {
          const name = passkey.name ?? t('auth.account.passkey');
          return (
            <div className="row" key={passkey.id}>
              <span className="grow">
                <span className="one">{name}</span>
                <span className="sub">{t('auth.account.addedOn', { date: date(passkey.createdAt) })}</span>
              </span>
              <button type="button" className="link small danger" disabled={busy} onClick={() => void remove(passkey.id, name)}>
                {t('auth.account.remove')}
              </button>
            </div>
          );
        })}
        {passkeysSupported() && (
          <button type="button" className="row link-row" disabled={busy} onClick={() => void add()}>
            {t('auth.account.addPasskey')}
          </button>
        )}
      </div>
      <p className="section-footer">{t('auth.account.passkeyHelp')}</p>
      <div role="alert" className="error">
        {error ? t(error) : null}
      </div>
      <div role="status" className="sub">
        {notice ? t(notice) : null}
      </div>
    </div>
  );
}
