import { useId, useState, type ChangeEvent } from 'react';
import { api } from '../../core/api.ts';
import { Avatar, usePhotoVersions } from '../../core/avatar.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { Sheet } from '../../core/Sheet.tsx';
import type { Placement } from './crop.ts';
import { CropEditor, cropToBlob } from './CropEditor.tsx';
import { setOwnPhoto } from './store.ts';

/** The longest display name the server takes (NFR-SEC-004). */
const NAME_MAX = 40;

/** FR-PROF-002, FR-ACC-003: one's photo and name at the top of the Me screen, to change. */
export function PhotoSection() {
  const { t } = useI18n();
  const { user, update } = useSession();
  const [name, setName] = useState(user.displayName);
  const [shownName, setShownName] = useState(user.displayName);
  if (shownName !== user.displayName) {
    setShownName(user.displayName);
    setName(user.displayName);
  }
  const [saved, setSaved] = useState(false);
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

  // FR-ACC-003: the name, right next to the photo; saved when the field is left.
  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === user.displayName) {
      setName(user.displayName);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api<{ user: typeof user }>('PUT', 'auth/display-name', { displayName: trimmed });
    setBusy(false);
    if (result.ok) {
      update(result.data.user);
      setSaved(true);
    } else {
      setName(user.displayName);
      setError(t('photos.nameInvalid'));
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
        <input
          className="photo-name"
          aria-label={t('photos.name')}
          value={name}
          maxLength={NAME_MAX}
          enterKeyHint="done"
          autoComplete="nickname"
          disabled={busy}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
          onBlur={() => void saveName()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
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
        {saved && (
          <p className="sub" role="status">
            {t('photos.nameSaved')}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {editing && (
        <Sheet title={t('photos.cropTitle')} onClose={stopEditing} closeLabel={t('confirm.cancel')}>
          <CropEditor image={editing} busy={busy} onDone={(placement) => void upload(placement)} />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Sheet>
      )}
      {dialog}
    </div>
  );
}
