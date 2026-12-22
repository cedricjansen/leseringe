import { useI18n } from '../../core/i18n.ts';
import { fillsRing, type ListEntry } from './readingList.ts';

/** FR-LIST-002, FR-LIST-006: the one thing worth knowing about an entry: a ring it would fill, whom it came from, the note, or its ring. */
export function EntryHint({ entry, rings }: { readonly entry: ListEntry; readonly rings: readonly string[] }) {
  const { t } = useI18n();
  const ring = entry.ring ? t(`books.ring.${entry.ring}`) : null;
  const fills = ring !== null && fillsRing(entry, rings);
  const text = fills ? t('books.list.fills', { ring }) : entry.from ? t('books.list.fromPerson', { name: entry.from.displayName }) : (entry.note ?? ring ?? t('books.list.noRing'));
  const marked = fills || (!entry.from && !entry.note && entry.ring);
  return (
    <span className="entry-hint sub">
      {marked && entry.ring && <i className={`dot dot-${entry.ring}`} aria-hidden="true" />}
      <span className="one">{text}</span>
    </span>
  );
}
