import { useRefresh } from '../../core/refresh.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { Avatar } from '../../core/avatar.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { BoneList, Skeleton } from '../../core/Skeleton.tsx';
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
  readonly reactions: readonly Reaction[];
  readonly canEdit: boolean;
  readonly canDelete: boolean;
}

type Kind = 'started' | 'finished';

/** FR-COMMENT-001: the app's limit, also kept by the server (NFR-SEC-004). */
export const COMMENT_MAX = 1000;
/** FR-COMMENT-007: the last comments shown when a thread opens. */
const SHOWN_AT_FIRST = 2;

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
}: {
  readonly bookId: string;
  readonly kind: Kind;
  readonly reactions: readonly Reaction[];
  readonly comments: number;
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
        <Reactions path={`books/${bookId}/reactions/${kind}`} reactions={reactions} />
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
      </div>
      {open && <Thread bookId={bookId} kind={kind} onCount={setCount} />}
    </>
  );
}

/**
 * FR-COMMENT-001 to FR-COMMENT-007: a thread, oldest first. Open, it shows the last two comments
 * with "Show N earlier comments" above, then the field. The field is not focused on opening, so
 * no keyboard comes up until the person taps it or "Reply".
 */
export function Thread({ bookId, kind, onCount, all = false }: { readonly bookId: string; readonly kind: Kind; readonly onCount?: (count: number) => void; readonly all?: boolean }) {
  const { t, language } = useI18n();
  const { ask, dialog } = useConfirm();
  const [comments, setComments] = useState<readonly Comment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(all);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const path = `books/${bookId}/comments/${kind}`;
  const refresh = useRefresh();

  const shown = (list: readonly Comment[]) => {
    setComments(list);
    onCount?.(list.filter((c) => !c.deleted).length);
  };

  useEffect(() => {
    let current = true;
    void api<{ comments: Comment[] }>('GET', path)
      .then((result) => {
        if (!current) return;
        if (result.ok) shown(result.data.comments);
        else setFailed(true);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
    // `shown` only sets state; the thread is asked for when its address changes, or on a pull.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, refresh]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(false);
    const result = await api<{ comments: Comment[] }>('POST', path, { body, ...(replyTo ? { answers: replyTo.id } : {}) }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError(true);
      return;
    }
    shown(result.data.comments);
    setDraft('');
    setReplyTo(null);
    setShowAll(true);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !editing.body.trim() || busy) return;
    setBusy(true);
    const result = await api<{ comments: Comment[] }>('PUT', `books/comments/${editing.id}`, { body: editing.body.trim() }).catch(() => null);
    setBusy(false);
    if (result?.ok) {
      shown(result.data.comments);
      setEditing(null);
    } else setError(true);
  };

  const remove = async (comment: Comment) => {
    if (!(await ask({ message: t('books.comments.confirmDelete'), confirm: t('books.comments.delete'), danger: true }))) return;
    const result = await api<{ comments: Comment[] }>('DELETE', `books/comments/${comment.id}`).catch(() => null);
    if (result?.ok) shown(result.data.comments);
    else setError(true);
  };

  const reply = (comment: Comment) => {
    setReplyTo(comment);
    // The keyboard comes because the person asked to reply (FR-COMMENT-007).
    field.current?.focus();
  };

  const when = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  if (failed) {
    return (
      <p className="error" role="alert">
        {t('books.comments.error')}
      </p>
    );
  }
  if (!comments) {
    return (
      <Skeleton className="thread">
        <BoneList count={1} lead="avatar" />
      </Skeleton>
    );
  }
  const earlier = showAll ? 0 : Math.max(0, comments.length - SHOWN_AT_FIRST);
  return (
    <section className="thread" aria-label={t('books.comments.title')}>
      {dialog}
      {earlier > 0 && (
        <button type="button" className="link small" onClick={() => setShowAll(true)}>
          {t(earlier === 1 ? 'books.comments.earlierOne' : 'books.comments.earlier', { count: earlier })}
        </button>
      )}
      {comments.length > 0 && (
        <ul className="comments">
          {comments.slice(earlier).map((comment) => (
            <li key={comment.id} className={`comment${comment.deleted ? ' deleted' : ''}`}>
              <Avatar user={comment.user} />
              <div className="comment-main">
                <div className="bubble">
                  <div className="comment-head">
                    <b>{comment.user.displayName}</b>
                    <time className="sub" dateTime={comment.createdAt}>
                      {when.format(new Date(comment.createdAt))}
                    </time>
                    {comment.edited && <span className="sub">{t('books.comments.edited')}</span>}
                  </div>
                  {comment.answers && (
                    <blockquote className="answers" aria-label={t('books.comments.answers', { name: comment.answers.user.displayName })}>
                      <b>{comment.answers.user.displayName}</b> {comment.answers.excerpt}
                    </blockquote>
                  )}
                  {comment.deleted ? (
                    <p className="sub">{t('books.comments.deleted')}</p>
                  ) : editing?.id === comment.id ? (
                    <form className="comment-edit" onSubmit={(e) => void saveEdit(e)}>
                      <textarea
                        className="field"
                        aria-label={t('books.comments.editField')}
                        value={editing.body}
                        maxLength={COMMENT_MAX}
                        rows={3}
                        onChange={(e) => setEditing({ id: comment.id, body: e.target.value })}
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
                    // FR-COMMENT-001: text only; links are not made clickable.
                    <p className="comment-body">{comment.body}</p>
                  )}
                </div>
                {!comment.deleted && editing?.id !== comment.id && (
                  <div className="comment-tools">
                    <Reactions path={`books/comments/${comment.id}/reactions`} reactions={comment.reactions} />
                    <button type="button" className="link small" onClick={() => reply(comment)}>
                      {t('books.comments.reply')}
                    </button>
                    {comment.canEdit && (
                      <button type="button" className="link small" onClick={() => setEditing({ id: comment.id, body: comment.body })}>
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
            <span className="grow one">{t('books.comments.replyingTo', { name: replyTo.user.displayName })}</span>
            <button type="button" className="link small" aria-label={t('books.comments.cancelReply')} onClick={() => setReplyTo(null)}>
              ×
            </button>
          </div>
        )}
        <div className="composer-row">
          <textarea
            ref={field}
            className="field"
            rows={1}
            aria-label={t('books.comments.field')}
            placeholder={t('books.comments.field')}
            value={draft}
            maxLength={COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="primary small" disabled={busy || !draft.trim()}>
            {t('books.comments.send')}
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
