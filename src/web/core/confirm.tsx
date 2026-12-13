import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './i18n.ts';

export interface ConfirmRequest {
  /** The question, e.g. "Delete “Book”? This cannot be undone." */
  readonly message: string;
  /** The label of the button that goes ahead, e.g. "Delete book". */
  readonly confirm: string;
  /** Shown in red, for something that removes or ends. */
  readonly danger?: boolean;
}

/**
 * Asks before something that cannot simply be undone, in the app itself, as an action sheet
 * like on the iPhone. The browser's own window.confirm is not used: Safari may refuse it without
 * showing anything, which leaves the button doing nothing.
 * Render `dialog` somewhere in the component; `ask` resolves to true when confirmed.
 */
export function useConfirm(): { readonly ask: (request: ConfirmRequest) => Promise<boolean>; readonly dialog: ReactNode } {
  const [pending, setPending] = useState<{ request: ConfirmRequest; answer: (yes: boolean) => void } | null>(null);
  const ask = useCallback(
    (request: ConfirmRequest) =>
      new Promise<boolean>((resolve) => {
        setPending({
          request,
          answer: (yes) => {
            setPending(null);
            resolve(yes);
          },
        });
      }),
    [],
  );
  const dialog = pending ? <ConfirmSheet request={pending.request} onAnswer={pending.answer} /> : null;
  return { ask, dialog };
}

function ConfirmSheet({ request, onAnswer }: { readonly request: ConfirmRequest; readonly onAnswer: (yes: boolean) => void }) {
  const { t } = useI18n();
  const messageId = useId();
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The safe choice has the focus, as in the iPhone's own action sheets.
    cancel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onAnswer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onAnswer]);

  return createPortal(
    <>
      <div className="scrim" onClick={() => onAnswer(false)} aria-hidden="true" />
      <div className="sheet confirm" role="alertdialog" aria-modal="true" aria-describedby={messageId} aria-label={request.confirm}>
        <p id={messageId}>{request.message}</p>
        <button type="button" className={`primary${request.danger ? ' destructive' : ''}`} onClick={() => onAnswer(true)}>
          {request.confirm}
        </button>
        <button type="button" className="alt" ref={cancel} onClick={() => onAnswer(false)}>
          {t('confirm.cancel')}
        </button>
      </div>
    </>,
    document.body,
  );
}
