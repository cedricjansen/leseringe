import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Avatar } from '../../core/avatar.tsx';
import { useI18n } from '../../core/i18n.ts';
import { mentionQuery, suggest, type Person } from './mentions.ts';

/**
 * FR-COMMENT-008: a comment field that offers people after "@". Choosing one writes "@Name" and
 * remembers the person, so the name becomes a mention when sent.
 */
export function MentionField({
  value,
  onChange,
  chosen,
  onChosen,
  people,
  onNeedPeople,
  fieldRef,
  label,
  placeholder,
  maxLength,
  rows,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly chosen: readonly Person[];
  readonly onChosen: (chosen: readonly Person[]) => void;
  readonly people: readonly Person[] | null;
  readonly onNeedPeople: () => void;
  readonly fieldRef: RefObject<HTMLTextAreaElement | null>;
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength: number;
  readonly rows: number;
}) {
  const { t } = useI18n();
  const [caret, setCaret] = useState(0);
  const typing = mentionQuery(value.slice(0, caret));
  const offered = typing && people ? suggest(people, typing.query) : [];
  // After a pick, the caret goes behind the name as soon as the new text is in the field.
  const caretAfterPick = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = caretAfterPick.current;
    const field = fieldRef.current;
    if (at === null || !field) return;
    caretAfterPick.current = null;
    field.focus();
    field.setSelectionRange(at, at);
  });

  const follow = (field: HTMLTextAreaElement) => {
    const at = field.selectionStart;
    setCaret(at);
    if (people === null && mentionQuery(field.value.slice(0, at))) onNeedPeople();
  };

  const pick = (person: Person) => {
    if (!typing) return;
    const written = `@${person.displayName} `;
    const next = value.slice(0, typing.start) + written + value.slice(caret);
    const at = typing.start + written.length;
    onChange(next);
    if (!chosen.some((c) => c.id === person.id)) onChosen([...chosen, person]);
    setCaret(at);
    caretAfterPick.current = at;
  };

  return (
    <div className="mention-field">
      {offered.length > 0 && (
        <ul className="mention-list" role="listbox" aria-label={t('books.comments.mentionList')}>
          {offered.map((person) => (
            <li key={person.id} role="option" aria-selected="false">
              <button
                type="button"
                // Keeps the keyboard up: the field does not lose focus to the button.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(person)}
              >
                <Avatar user={person} />
                <span className="one">{person.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={fieldRef}
        className="field"
        rows={rows}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(e) => {
          onChange(e.target.value);
          follow(e.target);
        }}
        onSelect={(e) => follow(e.currentTarget)}
      />
    </div>
  );
}
