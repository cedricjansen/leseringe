import { useId, useState, type ChangeEvent } from 'react';
import { api } from '../../core/api.ts';
import { Avatar, usePhotoVersions } from '../../core/avatar.tsx';
import { CameraBadge } from '../../core/CameraBadge.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import type { Placement } from './crop.ts';
import { CropEditor, cropToBlob } from './CropEditor.tsx';
import { setOwnPhoto } from './store.ts';

/**
 * FR-PROF-002, FR-ACC-006: the photo part of the "Edit profile" sheet: the photo, to add, change
 * or remove. A picked picture is placed in its circle right here, then saved.
 */
export function ProfilePhoto() {
  const { t } = useI18n();
  const { user } = useSession();
  const has = usePhotoVersions()[user.id] !== undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const input = useId();

  // A picked picture (an iPhone's HEIC too), upright, to place in the circle first.
  const [editing, setEditing] = useState<ImageBitmap | null>(null);
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      setEditing(await createImageBitmap(file, { imageOrientation: 'from-image' }));
    } catch {
      setError(t('photos.unreadable'));
    }
  };
  const stopEditing = () => {
    editing?.close();
    setEditing(null);
  };

  /** Sends the square chosen in the circle; the server makes the final photo from it. */
  const upload = async (placement: Placement) => {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      const body = await cropToBlob(editing, placement);
      const response = await fetch('/api/photos/me', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg', accept: 'application/json' }, body });
      const data = (await response.json().catch(() => ({}))) as { version?: string; error?: string };
      if (response.ok && data.version) {
        setOwnPhoto(user.id, data.version);
        stopEditing();
      } else setError(t(data.error === 'not_a_photo' ? 'photos.unreadable' : response.status === 429 ? 'photos.tooMany' : 'photos.failed'));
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

  if (editing) {
    return (
      <div className="photo-crop">
        <p className="section-title">{t('photos.cropTitle')}</p>
        <CropEditor image={editing} busy={busy} onDone={(placement) => void upload(placement)} />
        <button type="button" className="link" disabled={busy} onClick={stopEditing}>
          {t('confirm.cancel')}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="profile-photo">
      {/* The photo itself is the largest target: a tap on it, or on its badge, picks a picture. */}
      <label htmlFor={input} className={`photo-pick${busy ? ' disabled' : ''}`}>
        <Avatar user={user} size="large" />
        <CameraBadge />
      </label>
      <div className="photo-actions">
        <input id={input} className="visually-hidden" type="file" accept="image/*" aria-label={t(has ? 'photos.change' : 'photos.add')} disabled={busy} onChange={(event) => void choose(event)} />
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
      {dialog}
    </div>
  );
}
