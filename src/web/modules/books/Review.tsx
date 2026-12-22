import { useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { shorten } from './shorten.ts';

/** FR-BOOK-006, FR-BOOK-019: a review in quotation marks; a long one opens with "Read more". */
export function Review({ text }: { readonly text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const short = shorten(text);
  return (
    <div className="review-text">
      <span className="review">{t('books.quoted', { text: short !== null && !open ? `${short}…` : text })}</span>
      {short !== null && (
        <button type="button" className="link small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {t(open ? 'books.review.less' : 'books.review.more')}
        </button>
      )}
    </div>
  );
}
