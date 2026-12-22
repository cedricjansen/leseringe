import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api.ts';
import { PersonPhoto } from '../../core/PersonPage.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { useSession } from '../../core/session.ts';
import { BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { bodyParts, decodeMentions, encodeMentions, type Person } from './mentions.ts';
import { MentionField } from './MentionField.tsx';
import { threaded } from './threads.ts';
import { Reactions, type Reaction } from './Reactions.tsx';

/** FR-COMMENT-001 to FR-COMMENT-006: a comment as the server gives it to this viewer. */
export interface Comment {
  readonly id: string;
  readonly user: { readonly id: string; readonly displayName: string };
  readonly body: string;
  readonly createdAt: string;
  readonly edited: boolean;
  readonly deleted: boolean;
  readonly answers: { readonly id: string; readonly user: { readonly id: string; readonly displayName: string }; readonly excerpt: string } | null;
  /** FR-COMMENT-009: the shown comment it stands under. */
  readonly under: string | null;
  readonly reactions: readonly Reaction[];
  readonly canEdit: boolean;
  readonly canDelete: boolean;
  /** FR-COMMENT-008: the people mentioned whom this viewer may see. */
  readonly mentions: readonly Person[];
}

/** FR-BOARD-003, FR-BOARD-008: a start, a finish or a milestone. */
type Kind = 'started' | 'finished' | 'ring' | 'rings';

/** One entry's comments: the book entry, what happened, and on the book's page whose it is. */
export interface EntryRef {
  readonly bookId: string;
  readonly kind: Kind;
  readonly owner?: Person;
}

const pathOf = (entry: EntryRef) => `books/${entry.bookId}/comments/${entry.kind}`;

/** FR-COMMENT-001: the app's limit, also kept by the server (NFR-SEC-004). */
export const COMMENT_MAX = 1000;
/** FR-COMMENT-007: the last comments shown when a thread opens. */
const SHOWN_AT_FIRST = 2;
/** How long a comment stays marked after a tap on its quote. */
const FOUND_MS = 1600;

/** FR-COMMENT-009: from the photo of the person answered to the reply, with an arrow's head. */
function ReplyArrow({ down }: { readonly down: boolean }) {
  return down ? (
    <svg className="reply-arrow down" viewBox="0 0 10 8" width="10" height="8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 0v7M1 3l4 4 4-4" />
    </svg>
  ) : (
    <svg className="reply-arrow" viewBox="0 0 10 19" width="10" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 0v9a6 6 0 006 6h2M6 12l3 3-3 3" />
    </svg>
  );
}

function ChatGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 01-11.6 7.1L4 20l1.1-4.4A8 8 0 1121 12z" />
    </svg>
  );
}

/**
 * FR-BOARD-002, FR-COMMENT-007: an entry's reactions and its comment button with the count;
 * the button opens the thread under the entry, and closes it again.
 */
export function EntryActions({
  bookId,
  kind,
  reactions,
  comments,
  onPerson,
  bookmark,
}: {
  readonly bookId: string;
  readonly kind: Kind;
  readonly reactions: readonly Reaction[];
  /** FR-LIST-002: puts someone else's book on one's reading list. */
  readonly bookmark?: ReactNode;
  readonly comments: number;
  /** FR-COMMENT-008: opens a mentioned person's profile. */
  readonly onPerson?: (person: Person) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(comments);
  const [source, setSource] = useState(comments);
  if (source !== comments) {
    setSource(comments);
    setCount(comments);
  }
  return (
    <>
      <div className="entry-actions">
        <Reactions path={`books/${bookId}/reactions/${kind}`} reactions={reactions} doubleTap />
        <button
          type="button"
          className={`comment-button${open ? ' on' : ''}`}
          aria-expanded={open}
          aria-label={t(count === 1 ? 'books.comments.buttonOne' : 'books.comments.button', { count })}
          onClick={() => setOpen((o) => !o)}
        >
          <ChatGlyph />
          {count > 0 && <span>{count}</span>}
        </button>
        {bookmark}
      </div>
      {open && <Thread entries={[{ bookId, kind }]} onCount={setCount} {...(onPerson ? { onPerson } : {})} />}
    </>
  );
}

/**
 * FR-COMMENT-001 to FR-COMMENT-007: a thread, oldest first. Open, it shows the last two comments
 * with "Show N earlier comments" above, then the field. The field is not focused on opening, so
 * no keyboard comes up until the person taps it or "Reply".
 */
/** FR-COMMENT-008: a comment's text, its mentions highlighted and opening the profile. */
function CommentBody({ comment, onPerson }: { readonly comment: Comment; readonly onPerson?: ((person: Person) => void) | undefined }) {
  const { t } = useI18n();
  return (
    // FR-COMMENT-001: text only; links are not made clickable.
    <p className="comment-body">
      {bodyParts(comment.body, comment.mentions).map((part, index) =>
        'text' in part ? (
          part.text
        ) : 'someone' in part ? (
          <span key={index} className="mention">
            @{t('books.comments.someone')}
          </span>
        ) : onPerson ? (
          <button key={index} type="button" className="mention" onClick={() => onPerson(part.person)}>
            @{part.person.displayName}
          </button>
        ) : (
          <span key={index} className="mention">
            @{part.person.displayName}
          </span>
        ),
      )}
    </p>
  );
}

/** FR-COMMENT-003: with several entries, their comments are one conversation; the first takes new ones. */
export function Thread({
  entries,
  onCount,
  onPerson,
  all = false,
}: {
  readonly entries: readonly [EntryRef, ...EntryRef[]];
  readonly onCount?: (count: number) => void;
  readonly onPerson?: (person: Person) => void;
  readonly all?: boolean;
}) {
  const { t, locale } = useI18n();
  const { ask, dialog } = useConfirm();
  const { user } = useSession();
  // Each entry's comments by its address: the server answers a change with that entry's list.
  const [lists, setLists] = useState<ReadonlyMap<string, readonly Comment[]> | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(all);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string; chosen: readonly Person[] } | null>(null);
  // FR-COMMENT-008: the people chosen after "@" in the field, and whom one may mention here.
  const [chosen, setChosen] = useState<readonly Person[]>([]);
  const [peopleOf, setPeopleOf] = useState<ReadonlyMap<string, readonly Person[]>>(new Map());
  const asking = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const section = useRef<HTMLElement>(null);
  const [found, setFound] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const editField = useRef<HTMLTextAreaElement>(null);
  const paths = entries.map(pathOf);
  const addresses = paths.join(' ');
  /** The entry a shown comment is on. */
  const pathWith = (id: string) => paths.find((p) => lists?.get(p)?.some((c) => c.id === id)) ?? pathOf(entries[0]);
  // A reply joins the comment it answers; a new comment goes to the first entry.
  const path = replyTo ? pathWith(replyTo.id) : pathOf(entries[0]);
  const refresh = useRefresh();

  const shown = (at: string, list: readonly Comment[]) => {
    setLists((current) => new Map(current).set(at, list));
    onCount?.(list.filter((c) => !c.deleted).length);
  };

  useEffect(() => {
    let current = true;
    void Promise.all(addresses.split(' ').map(async (at) => ({ at, result: await api<{ comments: Comment[] }>('GET', at) })))
      .then((answers) => {
        if (!current) return;
        setFailed(answers.some(({ result }) => !result.ok));
        for (const { at, result } of answers) if (result.ok) shown(at, result.data.comments);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
    // `shown` only sets state; the thread is asked for when its address changes, or on a pull.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addresses, refresh]);

  // Who can be mentioned depends on whose entry it is.
  const needPeople = (at: string) => {
    if (asking.current.has(at)) return;
    asking.current.add(at);
    void api<{ people: Person[] }>('GET', `${at}/people`)
      .then((result) => result.ok && setPeopleOf((current) => new Map(current).set(at, result.data.people)))
      .catch(() => undefined)
      .finally(() => {
        asking.current.delete(at);
      });
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(false);
    const result = await api<{ comments: Comment[] }>('POST', path, { body: encodeMentions(body, chosen), ...(replyTo ? { answers: replyTo.id } : {}) }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError(true);
      return;
    }
    shown(path, result.data.comments);
    setDraft('');
    setChosen([]);
    setReplyTo(null);
    setShowAll(true);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !editing.body.trim() || busy) return;
    setBusy(true);
    const result = await api<{ comments: Comment[] }>('PUT', `books/comments/${editing.id}`, { body: encodeMentions(editing.body.trim(), editing.chosen) }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      shown(pathWith(editing.id), result.data.comments);
      setEditing(null);
    } else setError(true);
  };

  const remove = async (comment: Comment) => {
    if (!(await ask({ message: t('books.comments.confirmDelete'), confirm: t('books.comments.delete'), danger: true }))) return;
    const result = await api<{ comments: Comment[] }>('DELETE', `books/comments/${comment.id}`).catch(() => null);
    if (result?.ok) shown(pathWith(comment.id), result.data.comments);
    else setError(true);
  };

  const reply = (comment: Comment) => {
    setReplyTo(comment);
    // The keyboard comes because the person asked to reply (FR-COMMENT-007).
    field.current?.focus();
  };

  // FR-COMMENT-009: from a quote to the comment it quotes, marked for a moment.
  const jumpTo = (id: string) => {
    setShowAll(true);
    setFound(id);
  };
  useEffect(() => {
    if (found === null) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.current?.querySelector(`[data-comment="${found}"]`)?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    const timer = setTimeout(() => setFound(null), FOUND_MS);
    return () => clearTimeout(timer);
  }, [found]);

  const when = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  if (failed) {
    return (
      <p className="error" role="alert">
        {t('books.comments.error')}
      </p>
    );
  }
  if (!lists) {
    return (
      <Skeleton className="thread">
        <BoneList count={1} lead="avatar" />
      </Skeleton>
    );
  }
  const comments = paths.flatMap((at) => lists.get(at) ?? []);
  const spread = paths.filter((at) => (lists.get(at)?.length ?? 0) > 0).length > 1;
  /** FR-COMMENT-003: whose entry a comment is on, where that is not plain from its writer. */
  const place = (comment: Comment) => {
    const owner = spread ? entries.find((entry) => pathOf(entry) === pathWith(comment.id))?.owner : undefined;
    if (!owner || owner.id === comment.user.id) return null;
    return <span className="sub">{owner.id === user.id ? t('books.comments.onYours') : t('books.comments.onEntry', { name: owner.displayName })}</span>;
  };
  const earlier = showAll ? 0 : Math.max(0, comments.length - SHOWN_AT_FIRST);
  // FR-COMMENT-009: threads; the latest comments only until all are asked for (FR-COMMENT-007).
  const items = threaded(comments, earlier > 0 ? SHOWN_AT_FIRST : undefined);
  return (
    <section ref={section} className="thread" aria-label={t('books.comments.title')}>
      {dialog}
      {earlier > 0 && (
        <button type="button" className="link small" onClick={() => setShowAll(true)}>
          {t(earlier === 1 ? 'books.comments.earlierOne' : 'books.comments.earlier', { count: earlier })}
        </button>
      )}
      {comments.length > 0 && (
        <ul className="comments">
          {items.map(({ comment, depth, arrow, answered, passing }) => (
            <li
              key={comment.id}
              data-comment={comment.id}
              style={{ '--depth': depth } as CSSProperties}
              className={['comment', comment.deleted ? 'deleted' : '', depth > 0 ? 'reply' : '', answered ? 'answered' : '', found === comment.id ? 'found' : ''].filter(Boolean).join(' ')}
            >
              {passing.map((step) => (
                <span key={step} className="thread-line" style={{ '--step': step } as CSSProperties} aria-hidden="true" />
              ))}
              {arrow && <ReplyArrow down={arrow === 'down'} />}
              <PersonPhoto user={comment.user} onPerson={onPerson} />
              <div className="comment-main">
                <div className="bubble">
                  <div className="comment-head">
                    <b>{comment.user.displayName}</b>
                    <time className="sub" dateTime={comment.createdAt}>
                      {when.format(new Date(comment.createdAt))}
                    </time>
                    {place(comment)}
                    {comment.edited && <span className="sub">{t('books.comments.edited')}</span>}
                  </div>
                  {comment.answers && (
                    <blockquote className="answers" aria-label={t('books.comments.answers', { name: comment.answers.user.displayName })}>
                      <button type="button" title={t('books.comments.toAnswered')} onClick={() => comment.answers && jumpTo(comment.answers.id)}>
                        <b>{comment.answers.user.displayName}</b> {comment.answers.excerpt}
                      </button>
                    </blockquote>
                  )}
                  {comment.deleted ? (
                    <p className="sub">{t('books.comments.deleted')}</p>
                  ) : editing?.id === comment.id ? (
                    <form className="comment-edit" onSubmit={(e) => void saveEdit(e)}>
                      <MentionField
                        fieldRef={editField}
                        label={t('books.comments.editField')}
                        value={editing.body}
                        maxLength={COMMENT_MAX}
                        rows={3}
                        onChange={(body) => setEditing({ ...editing, body })}
                        chosen={editing.chosen}
                        onChosen={(next) => setEditing({ ...editing, chosen: next })}
                        people={peopleOf.get(pathWith(comment.id)) ?? null}
                        onNeedPeople={() => needPeople(pathWith(comment.id))}
                      />
                      <div className="comment-tools">
                        <button type="button" className="link small" onClick={() => setEditing(null)}>
                          {t('books.comments.cancel')}
                        </button>
                        <button type="submit" className="link small strong" disabled={busy || !editing.body.trim()}>
                          {t('books.comments.save')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <CommentBody comment={comment} onPerson={onPerson} />
                  )}
                </div>
                {!comment.deleted && editing?.id !== comment.id && (
                  <div className="comment-tools">
                    <Reactions path={`books/comments/${comment.id}/reactions`} reactions={comment.reactions} />
                    <button type="button" className="link small" onClick={() => reply(comment)}>
                      {t('books.comments.reply')}
                    </button>
                    {comment.canEdit && (
                      <button type="button" className="link small" onClick={() => {
                          const { text, chosen: mentioned } = decodeMentions(comment.body, comment.mentions);
                          setEditing({ id: comment.id, body: text, chosen: mentioned });
                        }}>
                        {t('books.comments.edit')}
                      </button>
                    )}
                    {comment.canDelete && (
                      <button type="button" className="link small danger" onClick={() => void remove(comment)}>
                        {t('books.comments.delete')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="composer" onSubmit={(e) => void send(e)}>
        {replyTo && (
          <div className="replying sub">
            <span className="grow replying-quote">
              <b className="one">{t('books.comments.replyingTo', { name: replyTo.user.displayName })}</b>
              <span className="one">{decodeMentions(replyTo.body, replyTo.mentions).text}</span>
            </span>
            <button type="button" className="link small" aria-label={t('books.comments.cancelReply')} onClick={() => setReplyTo(null)}>
              ×
            </button>
          </div>
        )}
        <div className="composer-row">
          <MentionField
            fieldRef={field}
            rows={1}
            label={t('books.comments.field')}
            placeholder={t('books.comments.hint')}
            value={draft}
            maxLength={COMMENT_MAX}
            onChange={setDraft}
            chosen={chosen}
            onChosen={setChosen}
            people={peopleOf.get(path) ?? null}
            onNeedPeople={() => needPeople(path)}
          />
          <button type="submit" className="primary small send" aria-label={t('books.comments.send')}
            // NFR-UX-010: the field keeps the focus, so nothing moves under the finger.
            onMouseDown={(e) => e.preventDefault()}
            disabled={busy || !draft.trim()}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />
            </svg>
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {t('books.comments.sendError')}
          </p>
        )}
      </form>
    </section>
  );
}
