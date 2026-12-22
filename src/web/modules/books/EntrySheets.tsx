import { useState } from 'react';
import { useI18n } from '../../core/i18n.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { showToast } from '../../core/toast.tsx';
import { BookCover } from './BookCover.tsx';
import { EntryHint } from './EntryHint.tsx';
import { addToList, again, fillsRing, removeById, saveNote, startEntry, tickOff, type ListEntry } from './readingList.ts';

/** What is open over the list: an entry, or the question whether a read book counts. */
export interface OpenEntry {
  readonly entry: ListEntry;
  readonly read: boolean;
}

/** FR-LIST-003, FR-LIST-005, FR-LIST-008: an entry's sheet, and the one for "I've read it". */
export function EntrySheets({ open, rings, onChange }: { readonly open: OpenEntry; readonly rings: readonly string[]; readonly onChange: (next: OpenEntry | null) => void }) {
  const { t, locale } = useI18n();
  const { entry } = open;
  const [note, setNote] = useState(entry.note ?? '');
  const failed = () => showToast(t('books.error'));

  // The note is kept when the sheet goes, in whichever way.
  const keepNote = async () => {
    if (note.trim() !== (entry.note ?? '') && !(await saveNote(entry, note.trim()))) failed();
  };
  const close = () => {
    void keepNote();
    onChange(null);
  };
  const remove = async () => {
    onChange(null);
    if (!(await removeById(entry.id))) return failed();
    const back = { ...again(entry), note: note.trim() || null };
    showToast(t('books.list.removed'), { label: t('books.list.undo'), run: () => void addToList(back).then((result) => typeof result !== 'string' || failed()) });
  };
  const tick = async () => {
    onChange(null);
    if (!(await tickOff(entry, true))) return failed();
    showToast(t('books.list.ticked'), { label: t('books.list.undo'), run: () => void tickOff(entry, false).then((ok) => ok || failed()) });
  };

  if (open.read) {
    return (
      <Sheet title={t('books.list.read')} onClose={() => onChange(null)} closeLabel={t('confirm.cancel')}>
        <p className="sub">{t('books.list.readQuestion', { title: entry.title })}</p>
        <div className="list">
          <button type="button" className="row" onClick={() => startEntry(entry, true)}>
            <span className="grow">
              <b>{t('books.list.count')}</b>
              <span className="sub">{t('books.list.countSub')}</span>
            </span>
          </button>
          <button type="button" className="row" onClick={() => void tick()}>
            <span className="grow">
              <b>{t('books.list.only')}</b>
              <span className="sub">{t('books.list.onlySub')}</span>
            </span>
          </button>
        </div>
      </Sheet>
    );
  }
  const names = new Intl.ListFormat(locale).format(entry.also.map((p) => p.displayName));
  return (
    <Sheet title={t('books.list.title')} onClose={close}>
      <div className="chosen">
        <BookCover title={entry.title} ring={entry.ring} coverUrl={entry.coverUrl} />
        <span className="grow">
          <b>{entry.title}</b>
          <span className="sub">{entry.author ?? t('books.list.ownEntry')}</span>
          <EntryHint entry={entry} rings={rings} />
          {entry.from && fillsRing(entry, rings) && <span className="sub">{t('books.list.fromPerson', { name: entry.from.displayName })}</span>}
          {entry.also.length > 0 && <span className="sub">{t(entry.also.length === 1 ? 'books.list.alsoOne' : 'books.list.also', { names })}</span>}
        </span>
      </div>
      <input className="field" aria-label={t('books.list.note')} placeholder={t('books.list.noteHint')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <button
        type="button"
        className="primary"
        onClick={() => {
          void keepNote();
          startEntry(entry);
        }}
      >
        {t('books.start')}
      </button>
      <div className="list">
        <button
          type="button"
          className="row"
          onClick={() => {
            void keepNote();
            onChange({ entry, read: true });
          }}
        >
          <span className="grow">{t('books.list.read')}</span>
        </button>
        <button type="button" className="row danger" onClick={() => void remove()}>
          <span className="grow">{t('books.list.remove')}</span>
        </button>
      </div>
    </Sheet>
  );
}
