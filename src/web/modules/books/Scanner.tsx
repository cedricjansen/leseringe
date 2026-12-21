import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { isbnFromBarcode, makeDecoder } from './scan.ts';

type State = 'starting' | 'scanning' | 'notBook' | 'denied' | 'none' | 'failed';

/** The camera API is missing without HTTPS and in some browsers, whatever the types say. */
const hasCamera = () => typeof (navigator.mediaDevices as MediaDevices | undefined)?.getUserMedia === 'function';

/** How often the picture is read. */
const EVERY_MS = 120;

/**
 * FR-BOOK-013: the barcode scanner, over the whole screen. The camera runs only while it is open:
 * it stops when an ISBN is read, on Close or Escape, and when the app goes to the background.
 * The picture is read on the device and never sent anywhere.
 */
export function Scanner({ onIsbn, onClose }: { readonly onIsbn: (isbn: string) => void; readonly onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<State>(() => (hasCamera() ? 'starting' : 'none'));
  const found = useEffectEvent((isbn: string) => onIsbn(isbn));
  const leave = useEffectEvent(() => onClose());

  useEffect(() => {
    close.current?.focus();
    if (!hasCamera()) return undefined;
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const run = async () => {
      const decoder = makeDecoder();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (error) {
        if (!stopped) setState(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : error instanceof DOMException && error.name === 'NotFoundError' ? 'none' : 'failed');
        return;
      }
      const element = video.current;
      if (stopped || !element) return stop();
      element.srcObject = stream;
      try {
        await element.play();
        const decode = await decoder;
        if (stopped) return undefined;
        setState('scanning');
        const tick = async () => {
          if (stopped) return;
          const code = await decode(element).catch(() => null);
          if (stopped) return;
          if (code) {
            const isbn = isbnFromBarcode(code);
            if (isbn) {
              navigator.vibrate?.(30);
              stop();
              found(isbn);
              return;
            }
            setState('notBook');
          }
          timer = setTimeout(() => void tick(), EVERY_MS);
        };
        void tick();
      } catch {
        if (!stopped) setState('failed');
        stop();
      }
      return undefined;
    };
    void run();
    const hidden = () => document.hidden && leave();
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && leave();
    document.addEventListener('visibilitychange', hidden);
    document.addEventListener('keydown', escape);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hidden);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const problem = state === 'denied' || state === 'none' || state === 'failed';
  return (
    <div className={`scanner${problem ? ' problem' : ''}`} role="dialog" aria-modal="true" aria-label={t('books.scan.title')}>
      <video ref={video} muted playsInline autoPlay aria-hidden="true" />
      {!problem && (
        <div className={`scan-frame${state === 'scanning' || state === 'notBook' ? ' live' : ''}`} aria-hidden="true">
          <span className="scan-line" />
        </div>
      )}
      <button ref={close} type="button" className="nav-action glass round scan-close" aria-label={t('books.scan.close')} onClick={onClose}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <p className="scan-hint glass" role={problem ? 'alert' : 'status'}>
        {t(`books.scan.${state}`)}
      </p>
    </div>
  );
}
