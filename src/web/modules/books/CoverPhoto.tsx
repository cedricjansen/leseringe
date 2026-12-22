import { useId, useState, type ChangeEvent } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { BookCover, isCoverPhoto } from './BookCover.tsx';
import { CornerEditor } from './CornerEditor.tsx';

const Camera = ({ size }: { readonly size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 8h4l1.6-2.5h6.8L17 8h4v11H3z" />
    <circle cx="12" cy="13" r="3.6" />
  </svg>
);

/**
 * FR-BOOK-018: a book's cover with a camera badge: photograph the cover, or choose a photo, pull
 * the corners onto the book, and it becomes the cover. `onChange` gets its name, or null once removed.
 */
export function CoverPhoto({
  title,
  ring,
  coverUrl,
  large = false,
  onChange,
}: {
  readonly title: string;
  readonly ring: string | null;
  readonly coverUrl: string | null;
  /** FR-PAGE-002: the book page's own cover. */
  readonly large?: boolean;
  readonly onChange: (coverUrl: string | null) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [camera, library] = [useId(), useId()];
  const has = coverUrl !== null && isCoverPhoto(coverUrl);

  const close = () => {
    image?.close();
    setImage(null);
    setError(null);
    setOpen(false);
  };
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      // An iPhone's HEIC too, upright.
      setImage(await createImageBitmap(file, { imageOrientation: 'from-image' }));
    } catch {
      setError('books.cover.unreadable');
    }
  };
  const upload = async (cover: Promise<Blob>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/books/covers', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg', accept: 'application/json' }, body: await cover });
      const data = (await response.json().catch(() => ({}))) as { coverUrl?: string; error?: string };
      if (response.ok && data.coverUrl) {
        onChange(data.coverUrl);
        close();
      } else setError(data.error === 'not_a_photo' ? 'books.cover.unreadable' : response.status === 429 ? 'books.cover.tooMany' : 'books.cover.failed');
    } catch {
      setError('books.cover.failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <span className={`cover-photo${large ? ' large' : ''}`}>
        <BookCover key={coverUrl} title={title} ring={ring} coverUrl={coverUrl} large={large} />
        <button type="button" className="cover-badge" aria-label={t(has ? 'books.cover.change' : 'books.cover.add')} onClick={() => setOpen(true)}>
          <span>
            <Camera size={16} />
          </span>
        </button>
      </span>
      {open && (
        <Sheet title={t(image ? 'books.cover.corners' : 'books.cover.sheet')} closeLabel={t('confirm.cancel')} onClose={close}>
          {image ? (
            <CornerEditor image={image} busy={busy} onDone={(cover) => void upload(cover)} />
          ) : (
            <>
              <div className="list">
                <input id={camera} className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={(event) => void choose(event)} />
                <label htmlFor={camera} className="row">
                  <Camera size={22} />
                  <span className="grow">{t('books.cover.take')}</span>
                </label>
                <input id={library} className="visually-hidden" type="file" accept="image/*" onChange={(event) => void choose(event)} />
                <label htmlFor={library} className="row">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="3" />
                    <path d="M3 17l5-5 4 4 3-3 6 5" />
                  </svg>
                  <span className="grow">{t('books.cover.choose')}</span>
                </label>
                {has && (
                  <button
                    type="button"
                    className="row danger"
                    onClick={() => {
                      onChange(null);
                      close();
                    }}
                  >
                    <span className="grow">{t('books.cover.remove')}</span>
                  </button>
                )}
              </div>
              <p className="section-footer">{t('books.cover.note')}</p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {t(error)}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
