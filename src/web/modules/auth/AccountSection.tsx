import { Bone, Skeleton } from '../../core/Skeleton.tsx';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useMePages, useProfilePhoto, useSession } from '../../core/session.ts';
import { Avatar } from '../../core/avatar.tsx';
import { CameraBadge } from '../../core/CameraBadge.tsx';
import { Sheet } from '../../core/Sheet.tsx';
import { NavBar } from '../../core/NavBar.tsx';
import { RowIcon } from '../../core/icons.tsx';
import { EmailPage } from './EmailPage.tsx';
import { NewPassword, newPasswordReady } from './NewPassword.tsx';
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

/** FR-ACC-006: one's photo and name at the top of the Me screen, changed in "Edit profile". */
export function ProfileHeader() {
  const { t } = useI18n();
  const { user } = useSession();
  const photo = useProfilePhoto();
  const [editing, setEditing] = useState(false);
  return (
    <div className="profile-head">
      {photo ? (
        <button type="button" className="photo-pick" aria-label={t('auth.profile.photo')} onClick={() => setEditing(true)}>
          <Avatar user={user} size="large" />
          <CameraBadge />
        </button>
      ) : (
        <Avatar user={user} size="large" />
      )}
      <h2 className="one">{user.displayName}</h2>
      <button type="button" className="tonal" onClick={() => setEditing(true)}>
        <EditGlyph />
        {t('auth.profile.edit')}
      </button>
      {editing && <EditProfileSheet onClose={() => setEditing(false)} />}
    </div>
  );
}

function EditGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}

/**
 * FR-ACC-006, FR-ACC-003: "Edit profile": the photo (from the module offering photos) and the
 * display name. Save keeps the name; Cancel leaves it as it was.
 */
function EditProfileSheet({ onClose }: { readonly onClose: () => void }) {
  const { t } = useI18n();
  const { user, update } = useSession();
  const photo = useProfilePhoto();
  const [name, setName] = useState(user.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  async function save() {
    if (busy) return;
    if (trimmed === user.displayName) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api<{ user: typeof user }>('PUT', 'auth/display-name', { displayName: trimmed }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      update(result.data.user);
      onClose();
    } else setError(t('auth.account.nameInvalid'));
  }

  return (
    <Sheet title={t('auth.profile.edit')} onClose={onClose} action={{ label: t('auth.profile.save'), onClick: () => void save(), disabled: busy || !trimmed }}>
      <div className="edit-profile">
        {photo ? (
          <photo.Photo />
        ) : (
          <div className="profile-photo">
            <Avatar user={user} size="large" />
          </div>
        )}
        <p className="section-title">{t('auth.displayName')}</p>
        <input
          className="field"
          aria-label={t('auth.displayName')}
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          enterKeyHint="done"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
          }}
        />
        <p className="section-footer">{t('auth.profile.nameHelp')}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** FR-ACC-007, FR-ACC-004, FR-ACC-005: the account part of the Settings screen. */
export function AccountSection() {
  const { t } = useI18n();
  const pages = useMePages();
  // Loaded again whenever the section shows, e.g. after a passkey was added on its page.
  const { account } = useAccount();
  const passkeyCount = account?.passkeys.length ?? 0;
  return (
    <>
      <p className="section-title">{t('auth.account.title')}</p>
      <div className="list">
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
          <button type="button" className="row" onClick={() => pages.open(<EmailPage current={account.email ?? ''} />)}>
            <RowIcon name="email" />
            <span className="row-label">{t('auth.email')}</span>
            <span className="row-value one end">{account.email}</span>
            <span className="chevron-right sub" aria-hidden="true">
              ›
            </span>
          </button>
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
      {account?.google && <p className="section-footer">{t('auth.account.googleLinked')}</p>}
    </>
  );
}

/**
 * FR-ACC-001, FR-ACC-002, NFR-UI-014: last in Settings, as on the iPhone: Sign out and Delete
 * account as red text without an icon, each in its own group. Both ask first.
 */
export function SessionActions() {
  const { t } = useI18n();
  const { signedOut } = useSession();
  const { ask, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The server may want a fresh sign-in first, or someone else as admin of groups that still
  // have members, or another app admin.
  const [blocked, setBlocked] = useState<{ key: string; names?: string } | null>(null);

  // FR-ACC-002: the session ends on the server, then the sign-in screen shows.
  async function endSession() {
    setBusy(true);
    const result = await api('POST', 'auth/sign-out', {}).catch(() => null);
    setBusy(false);
    if (result?.ok || result?.status === 401) signedOut();
    else setMessage('auth.error.generic');
  }
  async function signOut() {
    setMessage(null);
    if (!(await ask({ message: t('auth.account.signOutQuestion'), confirm: t('auth.account.signOut') }))) return;
    await endSession();
  }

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

  return (
    <>
      <div className="list sign-out">
        <button type="button" className="row danger" disabled={busy} onClick={() => void signOut()}>
          {t('auth.account.signOut')}
        </button>
      </div>
      {message && (
        <p className="error" role="alert">
          {t(message)}
        </p>
      )}
      <div className="list delete-account">
        <button type="button" className="row danger" disabled={busy} onClick={() => void deleteAccount()}>
          {t('auth.account.delete')}
        </button>
      </div>
      {blocked && (
        <div className="saved" role="alert">
          <p className="error">{t(blocked.key, { names: blocked.names ?? '' })}</p>
          {blocked.key === 'auth.account.deleteSignInAgain' && (
            <button type="button" className="link" disabled={busy} onClick={() => void endSession()}>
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
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!newPasswordReady(next, repeat)) return;
    setBusy(true);
    setError(null);
    const result = await api('POST', 'auth/password', { currentPassword: current, newPassword: next }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      setDone(true);
      setCurrent('');
      setNext('');
      setRepeat('');
    } else if (result?.status === 429) setError('auth.error.tooMany');
    else setError(result?.data.error === 'invalid_credentials' ? 'auth.account.wrongPassword' : 'auth.error.generic');
  }

  return (
    <div className="settings">
      <NavBar back={{ label: t('me.settings'), onClick: pages.close }} title={t('auth.account.changePassword')} />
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
        <NewPassword id="new-password" password={next} repeat={repeat} onPassword={setNext} onRepeat={setRepeat} />
        <button type="submit" className="primary" disabled={busy || !current || !newPasswordReady(next, repeat)}>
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
  const { t, locale } = useI18n();
  const { ask, dialog } = useConfirm();
  const pages = useMePages();
  const { account, reload } = useAccount();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });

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
      <NavBar back={{ label: t('me.settings'), onClick: pages.close }} title={t('auth.account.passkeys')} />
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
