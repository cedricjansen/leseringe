import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { isEmoji, MAX_EMOJI_LENGTH } from './emoji.ts';

/** FR-BOARD-002, FR-BOARD-004: one emoji on an entry and who used it (only people the viewer may see). */
export interface Reaction {
  readonly emoji: string;
  readonly count: number;
  readonly mine: boolean;
  readonly people: readonly { readonly id: string; readonly displayName: string }[];
}

interface Person {
  readonly id: string;
  readonly displayName: string;
}

/** The reactions after the viewer adds (`on`) or takes back an emoji, shown before the server answers. */
export function withReaction(reactions: readonly Reaction[], emoji: string, me: Person, on: boolean): Reaction[] {
  const found = reactions.find((r) => r.emoji === emoji);
  if (on) {
    if (found?.mine) return [...reactions];
    if (!found) return [...reactions, { emoji, count: 1, mine: true, people: [me] }];
    return reactions.map((r) => (r === found ? { ...r, count: r.count + 1, mine: true, people: [...r.people, me] } : r));
  }
  if (!found?.mine) return [...reactions];
  if (found.count <= 1) return reactions.filter((r) => r !== found);
  return reactions.map((r) => (r === found ? { ...r, count: r.count - 1, mine: false, people: r.people.filter((p) => p.id !== me.id) } : r));
}

/** Emojis offered first; any other single emoji can be typed. */
const COMMON = ['👏', '❤️', '😂', '😮', '😢', '🔥', '🎉', '📚', '👍', '🤩', '🤔', '😴'];
/** How long a finger rests on a reaction before the names show (FR-BOARD-004). */
const HOLD_MS = 450;

/**
 * FR-BOARD-002, FR-BOARD-004, FR-BOARD-005: the used reactions of an entry plus "add reaction".
 * Tapping one adds it, or takes one's own back. Who reacted shows on hover (mouse) or when
 * pressed and held (touch); a hold does not also toggle.
 */
export function Reactions({
  bookId,
  kind,
  reactions: initial,
}: {
  readonly bookId: string;
  readonly kind: 'started' | 'finished';
  readonly reactions: readonly Reaction[];
}) {
  const { t } = useI18n();
  const { user } = useSession();
  const [reactions, setReactions] = useState<readonly Reaction[]>(initial);
  // A reloaded board brings the reactions anew.
  const [source, setSource] = useState(initial);
  if (source !== initial) {
    setSource(initial);
    setReactions(initial);
  }
  const [picking, setPicking] = useState(false);
  const [tip, setTip] = useState<{ emoji: string; right: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const latest = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const me = { id: user.id, displayName: user.displayName };
  const name = (person: Person) => (person.id === user.id ? t('books.react.you') : person.displayName);

  const change = async (emoji: string, on: boolean) => {
    const before = reactions;
    const ask = ++latest.current;
    setFailed(false);
    setReactions(withReaction(reactions, emoji, me, on));
    const path = `books/${bookId}/reactions/${kind}`;
    const result = on
      ? await api<{ reactions: Reaction[] }>('PUT', path, { emoji })
      : await api<{ reactions: Reaction[] }>('DELETE', `${path}?emoji=${encodeURIComponent(emoji)}`);
    if (ask !== latest.current) return;
    if (result.ok) setReactions(result.data.reactions);
    else {
      setReactions(before);
      setFailed(true);
    }
  };

  const show = (emoji: string, target: HTMLElement) => {
    const box = target.getBoundingClientRect();
    setTip({ emoji, right: box.left > window.innerWidth / 2 });
  };
  const hide = () => {
    clearTimeout(timer.current);
    setTip(null);
  };
  const press = (emoji: string) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    held.current = false;
    if (event.pointerType === 'mouse') return;
    const target = event.currentTarget;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      held.current = true;
      show(emoji, target);
    }, HOLD_MS);
  };
  const release = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== 'mouse') hide();
  };

  return (
    <>
      <div className="reacts">
        {reactions.map((reaction) => {
          const names = reaction.people.map(name).join(', ');
          return (
            <span key={reaction.emoji} className="react-wrap">
              <button
                type="button"
                className={`react${reaction.mine ? ' on' : ''}`}
                aria-pressed={reaction.mine}
                aria-label={t('books.react.chip', { emoji: reaction.emoji, count: reaction.count, names })}
                onClick={() => {
                  if (held.current) {
                    held.current = false;
                    return;
                  }
                  void change(reaction.emoji, !reaction.mine);
                }}
                onPointerEnter={(event) => event.pointerType === 'mouse' && show(reaction.emoji, event.currentTarget)}
                onPointerLeave={(event) => event.pointerType === 'mouse' && hide()}
                onPointerDown={press(reaction.emoji)}
                onPointerUp={release}
                onPointerCancel={release}
                onContextMenu={(event) => event.preventDefault()}
              >
                {reaction.emoji} {reaction.count}
              </button>
              {tip?.emoji === reaction.emoji && (
                <span className={`tip${tip.right ? ' right' : ''}`} aria-hidden="true">
                  {reaction.emoji} {names}
                </span>
              )}
            </span>
          );
        })}
        <button type="button" className="react add-react" aria-label={t('books.react.add')} onClick={() => setPicking(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M20 11.5A9 9 0 1111.5 3M8.5 14.5c2 2 5 2 7 0M9 9h.01M15 9h.01M18.5 2v7M15 5.5h7" />
          </svg>
        </button>
      </div>
      {failed && (
        <p className="error" role="alert">
          {t('books.react.error')}
        </p>
      )}
      {picking && (
        <EmojiSheet
          onPick={(emoji) => {
            setPicking(false);
            void change(emoji, true);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** FR-BOARD-005: common emojis to tap, or any single emoji typed. */
function EmojiSheet({ onPick, onClose }: { readonly onPick: (emoji: string) => void; readonly onClose: () => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = typed.trim();
    if (isEmoji(value)) onPick(value);
    else setWrong(true);
  };

  return (
    <Sheet title={t('books.react.add')} onClose={onClose}>
      <div className="emo">
        {COMMON.map((emoji) => (
          <button key={emoji} type="button" onClick={() => onPick(emoji)}>
            {emoji}
          </button>
        ))}
      </div>
      <form onSubmit={submit} noValidate>
        <input
          className="field"
          aria-label={t('books.react.any')}
          placeholder={t('books.react.any')}
          maxLength={MAX_EMOJI_LENGTH}
          autoComplete="off"
          aria-invalid={wrong}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setWrong(false);
          }}
        />
        {wrong && (
          <p className="error" role="alert">
            {t('books.react.wrong')}
          </p>
        )}
        <button type="submit" className="primary">
          {t('books.react.send')}
        </button>
      </form>
    </Sheet>
  );
}
