import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { EmojiPicker } from '../../core/EmojiPicker.tsx';
import { HEART, HEART_EVENT } from './doubleTap.ts';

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

/** How long a finger rests on a reaction before the names show (FR-BOARD-004). */
const HOLD_MS = 450;

/**
 * FR-BOARD-002, FR-BOARD-004, FR-BOARD-005: the used reactions of an entry plus "add reaction".
 * Tapping one adds it, or takes one's own back. Who reacted shows on hover (mouse) or when
 * pressed and held (touch); a hold does not also toggle.
 */
export function Reactions({
  path,
  reactions: initial,
  doubleTap = false,
}: {
  /** Where the reactions live: an entry's (books/<id>/reactions/<kind>) or a comment's (FR-COMMENT-006). */
  readonly path: string;
  readonly reactions: readonly Reaction[];
  /** FR-BOARD-011: an entry's own reactions, which a double tap on its card adds a ❤️ to. */
  readonly doubleTap?: boolean;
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

  // FR-BOARD-011: a double tap on the entry's card only adds the heart, never takes it back.
  const box = useRef<HTMLDivElement>(null);
  const addHeart = useEffectEvent(() => {
    if (!reactions.some((r) => r.emoji === HEART && r.mine)) void change(HEART, true);
  });
  useEffect(() => {
    const card = doubleTap ? box.current?.closest('.double-tap') : null;
    if (!card) return undefined;
    const listen = () => addHeart();
    card.addEventListener(HEART_EVENT, listen);
    return () => card.removeEventListener(HEART_EVENT, listen);
  }, [doubleTap]);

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
      <div className="reacts" ref={box}>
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
        <EmojiPicker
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

/**
 * FR-BOARD-011: the heart that pops up where an entry was double-tapped; `pops` counts the taps,
 * so each one plays it again. Decoration only: screen readers use the reaction button.
 */
export function HeartPop({ pops }: { readonly pops: number }) {
  if (pops === 0) return null;
  return (
    <span key={pops} className="heart-pop" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="72" height="72">
        <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.7 1.2 4.6 2.8l.7 1.1.7-1.1c.9-1.6 2.5-2.8 4.6-2.8 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="#ff2d55" />
      </svg>
    </span>
  );
}
