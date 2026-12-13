import { useId, useState, type ChangeEvent } from 'react';
import { api } from '../../core/api.ts';
import { Avatar, usePhotoVersions } from '../../core/avatar.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { shrinkForUpload } from './shrink.ts';
import { setOwnPhoto } from './store.ts';

/** FR-PROF-002: one's photo at the top of the Me screen, to add, change or remove. */
export function PhotoSection() {
  const { t } = useI18n();
  const { user } = useSession();
  const has = usePhotoVersions()[user.id] !== undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const input = useId();

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      let body: Blob;
      try {
        body = await shrinkForUpload(file);
      } catch {
        setError(t('photos.unreadable'));
        return;
      }
      const response = await fetch('/api/photos/me', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg', accept: 'application/json' }, body });
      const data = (await response.json().catch(() => ({}))) as { version?: string; error?: string };
      if (response.ok && data.version) setOwnPhoto(user.id, data.version);
      else setError(t(data.error === 'not_a_photo' ? 'photos.unreadable' : response.status === 429 ? 'photos.tooMany' : 'photos.failed'));
    } catch {
      setError(t('photos.failed'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await ask({ message: t('photos.removeQuestion'), confirm: t('photos.remove'), danger: true }))) return;
    setBusy(true);
    const result = await api('DELETE', 'photos/me');
    setBusy(false);
    if (result.ok) setOwnPhoto(user.id, null);
    else setError(t('photos.failed'));
  };

  return (
    <div className="card photo-card">
      <Avatar user={user} size="large" />
      <div className="grow">
        <b className="one">{user.displayName}</b>
        <div className="photo-actions">
          <input id={input} className="visually-hidden" type="file" accept="image/*" disabled={busy} onChange={(event) => void choose(event)} />
          <label htmlFor={input} className={`link${busy ? ' disabled' : ''}`}>
            {busy ? t('photos.saving') : t(has ? 'photos.change' : 'photos.add')}
          </label>
          {has && (
            <button type="button" className="link" disabled={busy} onClick={() => void remove()}>
              {t('photos.remove')}
            </button>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {dialog}
    </div>
  );
}
