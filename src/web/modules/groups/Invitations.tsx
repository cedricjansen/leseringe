import { useCallback, useEffect, useState } from 'react';
import { api } from '../../core/api.ts';
import { useConfirm } from '../../core/confirm.tsx';
import { useI18n } from '../../core/i18n.ts';
import { forgetLink, rememberedLink, rememberLink } from '../../core/invitation.ts';
import { QrCode } from '../../core/QrCode.tsx';
import { useSession } from '../../core/session.ts';
import { Sheet } from '../../core/Sheet.tsx';

/** A link that works, as the server knows it: without its token (NFR-SEC-016). */
interface ActiveLink {
  readonly id: string;
  readonly expiresAt: string;
  readonly uses: number;
}
interface Group {
  readonly id: string;
  readonly name: string;
}

/**
 * FR-RBAC-005, FR-GROUP-015: a group's link. One per group: a new one replaces the current one,
 * which then stops working. Its address is known only on the device that made it.
 */
function useInvitation(groupId: string) {
  const { t } = useI18n();
  const { user } = useSession();
  const { ask, dialog } = useConfirm();
  // Undefined until the server has answered.
  const [current, setCurrent] = useState<ActiveLink | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(
    () =>
      api<{ invitations: ActiveLink[] }>('GET', `groups/${groupId}/invitations`).then(
        (result) => (result.ok ? (result.data.invitations[0] ?? null) : undefined),
        () => undefined,
      ),
    [groupId],
  );
  useEffect(() => {
    let here = true;
    void load().then((link) => {
      if (!here) return;
      if (link === undefined) setFailed(true);
      else setCurrent(link);
    });
    return () => {
      here = false;
    };
  }, [load]);

  const kept = current ? rememberedLink(user.id, groupId, current.id) : null;
  // NFR-SEC-022: the token after "#" never reaches the server in an address.
  const url = kept ? `${window.location.origin}/join#${kept}` : null;

  const create = async () => {
    if (busy) return;
    if (current && !(await ask({ message: t('groups.confirmNewLink'), confirm: t('groups.replaceLink') }))) return;
    setBusy(true);
    setFailed(false);
    setCopied(false);
    const result = await api<{ invitation: { id: string; token: string; expiresAt: string } }>('POST', `groups/${groupId}/invitations`, {}).catch(() => null);
    if (result?.ok) {
      const { id, token, expiresAt } = result.data.invitation;
      rememberLink(user.id, groupId, { id, token, expiresAt });
      setCurrent({ id, expiresAt, uses: 0 });
    } else setFailed(true);
    setBusy(false);
  };
  const revoke = async (id: string) => {
    if (busy || !(await ask({ message: t('groups.confirmRevoke'), confirm: t('groups.revoke'), danger: true }))) return;
    setBusy(true);
    setFailed(false);
    const result = await api('DELETE', `groups/${groupId}/invitations/${id}`).catch(() => null);
    if (result?.ok) {
      forgetLink(groupId);
      setCurrent(null);
    } else setFailed(true);
    setBusy(false);
  };
  // NFR-UX-008: Share only where the device can share.
  const share =
    typeof navigator.share === 'function'
      ? async () => {
          try {
            if (url) await navigator.share({ url });
          } catch {
            // Cancelled, or not allowed here: Copy is next to it.
          }
        }
      : null;
  const copy = async () => {
    try {
      if (url) await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  };
  return { current, url, busy, failed, copied, create, revoke, share, copy, dialog };
}

const useDay = () => {
  const { locale } = useI18n();
  return (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso));
};

/** FR-GROUP-014: the invitation as a ticket: the QR code to scan, Share and Copy. Without a link, it makes one. */
export function InviteSheet({ group, onClose }: { readonly group: Group; readonly onClose: () => void }) {
  const { t } = useI18n();
  const day = useDay();
  const link = useInvitation(group.id);
  const { current, busy, failed, create } = link;
  useEffect(() => {
    // Once: a failure is shown, and tried again only by hand.
    if (current === null && !busy && !failed) void create();
  }, [current, busy, failed, create]);

  return (
    <Sheet title={t('groups.inviteTo', { group: group.name })} onClose={onClose}>
      {link.dialog}
      <div className="invite-sheet">
        {link.url && current ? (
          <>
            <div className="ticket">
              <QrCode text={link.url} label={t('groups.qrLabel')} />
              <div className="ticket-stub">
                <b className="one">{group.name}</b>
                <span>{t('groups.ticketHint', { date: day(current.expiresAt) })}</span>
              </div>
            </div>
            <div className="ticket-actions">
              {link.share && (
                <button type="button" className="primary" onClick={() => void link.share?.()}>
                  {t('groups.share')}
                </button>
              )}
              <button type="button" className={link.share ? 'chip' : 'primary'} onClick={() => void link.copy()}>
                {t('groups.copy')}
              </button>
            </div>
            <p role="status" className="sub invite-status">
              {link.copied ? t('groups.copied') : ''}
            </p>
          </>
        ) : current ? (
          <>
            <p className="sub">{t('groups.linkElsewhere')}</p>
            <button type="button" className="primary" disabled={busy} onClick={() => void create()}>
              {t('groups.replaceLink')}
            </button>
          </>
        ) : (
          !failed && <div className="ticket waiting" aria-busy="true" />
        )}
        {failed && (
          <>
            <p className="error" role="alert">
              {t('groups.error')}
            </p>
            {current === null && (
              <button type="button" className="primary" disabled={busy} onClick={() => void create()}>
                {t('groups.createLink')}
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** FR-RBAC-005: in the group's settings: the admin creates the link, shares it, sees who joined, and revokes it. */
export function InvitationLinks({ group }: { readonly group: Group }) {
  const { t } = useI18n();
  const day = useDay();
  const { current, url, busy, failed, copied, create, revoke, share, copy, dialog } = useInvitation(group.id);
  const [showLink, setShowLink] = useState(false);
  const [showQr, setShowQr] = useState(false);

  return (
    <>
      {dialog}
      <p className="section-title">{t('groups.invitations')}</p>
      <div className="list">
        {current && (
          <>
            {url && (
              <div className="row fresh-link">
                <div className="invite-actions" role="group" aria-label={t('groups.newLink')}>
                  {share && (
                    <button type="button" className="chip" onClick={() => void share()}>
                      {t('groups.share')}
                    </button>
                  )}
                  <button type="button" className="chip" onClick={() => void copy()}>
                    {t('groups.copy')}
                  </button>
                  <button type="button" className="chip" onClick={() => setShowQr(true)}>
                    {t('groups.qr')}
                  </button>
                  <button type="button" className="chip" aria-expanded={showLink} onClick={() => setShowLink(!showLink)}>
                    {showLink ? t('groups.hideLink') : t('groups.showLink')}
                  </button>
                </div>
                {showLink && (
                  <span className="invite-url sub" aria-label={t('groups.linkText')}>
                    {url}
                  </span>
                )}
                <span role="status" className="sub invite-status">
                  {copied ? t('groups.copied') : ''}
                </span>
              </div>
            )}
            {url && showQr && <InviteSheet group={group} onClose={() => setShowQr(false)} />}
            <div className="row">
              <span className="grow">
                <span className="one">{t('groups.linkUntil', { date: day(current.expiresAt) })}</span>
                <span className="sub">
                  {current.uses === 0 ? t('groups.joinedNone') : current.uses === 1 ? t('groups.joinedOne') : t('groups.joinedMany', { count: current.uses })}
                </span>
              </span>
              <button type="button" className="link small danger" disabled={busy} onClick={() => void revoke(current.id)}>
                {t('groups.revoke')}
              </button>
            </div>
          </>
        )}
        <button
          type="button"
          className="row link-row"
          disabled={busy || current === undefined}
          onClick={() => {
            setShowLink(false);
            void create();
          }}
        >
          {current ? t('groups.replaceLink') : t('groups.createLink')}
        </button>
      </div>
      {failed && (
        <p className="error" role="alert">
          {t('groups.error')}
        </p>
      )}
      <p className="section-footer">{current && !url ? t('groups.linkElsewhere') : t('groups.inviteHelp')}</p>
    </>
  );
}
