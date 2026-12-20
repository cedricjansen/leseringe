import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './i18n.ts';

/** A sheet from the bottom over everything, closed with Done, a tap outside or Escape. */
export function Sheet({
  title,
  onClose,
  closeLabel,
  action,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  /** The close button's word, where "Done" would suggest something is kept, e.g. "Cancel". */
  readonly closeLabel?: string;
  /** A sheet that saves something: Cancel moves to the left, this button sits on the right. */
  readonly action?: { readonly label: string; readonly onClick: () => void; readonly disabled?: boolean };
  readonly children: ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // In <body>, above the tab bar: inside the screen, its animation would confine the overlay.
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {action ? (
          <div className="sheet-head with-action">
            <button type="button" className="link" onClick={onClose}>
              {closeLabel ?? t('confirm.cancel')}
            </button>
            <b id={titleId} className="one">
              {title}
            </b>
            <button type="button" className="link strong" disabled={action.disabled} onClick={action.onClick}>
              {action.label}
            </button>
          </div>
        ) : (
          <div className="sheet-head">
            <b id={titleId} className="one">
              {title}
            </b>
            <button type="button" className="link" onClick={onClose}>
              {closeLabel ?? t('sheet.close')}
            </button>
          </div>
        )}
        {children}
      </div>
    </>,
    document.body,
  );
}
