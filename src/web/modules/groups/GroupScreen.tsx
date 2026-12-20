import { Bone, BoneList, Skeleton } from '../../core/Skeleton.tsx';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { Avatar } from '../../core/avatar.tsx';
import { useConfirm } from '../../core/confirm.tsx';
import { ALL_GROUPS, loadGroupChoice, saveGroupChoice } from '../../core/groupChoice.ts';
import { useI18n } from '../../core/i18n.ts';
import type { GroupSwitcherProps } from '../../core/module.ts';
import { Sheet } from '../../core/Sheet.tsx';
import { usePersonViews } from '../../core/session.ts';
import { transition } from '../../core/transition.ts';
import { NavBar } from '../../core/NavBar.tsx';
import { QrCode } from '../../core/QrCode.tsx';
import { clearInvitation, pendingInvitation, type InvitationPreview } from '../../core/invitation.ts';

type Visibility = 'private' | 'public' | 'on_request';
const VISIBILITIES: readonly Visibility[] = ['private', 'public', 'on_request'];
const NAME_MAX = 40;
/** FR-GROUP-006: a search field from this many groups on. */
const SEARCH_FROM = 7;

interface MyGroup {
  readonly id: string;
  readonly name: string;
  readonly visibility: Visibility;
  readonly role: string;
  readonly memberCount: number;
}

interface Member {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
  readonly you: boolean;
}

interface GroupDetail {
  readonly id: string;
  readonly name: string;
  readonly visibility: Visibility;
  readonly role: string;
  readonly members: readonly Member[];
}

/** The remembered group, if the user is still in it, else the first. */
export function pickGroup(groups: readonly MyGroup[], saved: string | null): string | null {
  return groups.find((g) => g.id === saved)?.id ?? groups[0]?.id ?? null;
}

/**
 * FR-GROUP-004: what the board or map shows: "all" when chosen and there is more than one
 * group, or with no group at all (then only one's own books); otherwise a group.
 */
export function resolveChoice(groups: readonly { readonly id: string }[], saved: string | null, allowAll: boolean): string | null {
  if (groups.length === 0) return allowAll ? ALL_GROUPS : null;
  if (allowAll && saved === ALL_GROUPS && groups.length > 1) return ALL_GROUPS;
  return groups.find((g) => g.id === saved)?.id ?? groups[0]?.id ?? null;
}


/** The Group tab: switch between groups, see the members, create, manage and leave groups. */
export function GroupScreen() {
  const { t } = useI18n();
  const [groups, setGroups] = useState<readonly MyGroup[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [sheet, setSheet] = useState<'switch' | 'new' | null>(null);
  const [settings, setSettings] = useState(false);
  // FR-PROF-001: a member's profile, opened from the list.
  const [person, setPerson] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each reload asks for the list again, and then shows the preferred group if still there.
  const [reload, setReload] = useState<{ prefer: string | null | undefined }>({ prefer: undefined });
  // Counts loaded lists, so the chosen group's details are fetched again after each one.
  const [listed, setListed] = useState(0);
  const load = useCallback((prefer?: string | null) => {
    // Leaving or deleting the group closes its settings.
    if (prefer === null) transition('back', () => setSettings(false));
    setReload({ prefer });
  }, []);

  useEffect(() => {
    let current = true;
    void api<{ groups: MyGroup[] }>('GET', 'groups').then((result) => {
      if (!current) return;
      if (!result.ok) {
        setError('groups.error');
        return;
      }
      const saved = loadGroupChoice();
      const id = pickGroup(result.data.groups, reload.prefer === undefined ? saved : reload.prefer);
      setGroups(result.data.groups);
      setSelected(id);
      setListed((n) => n + 1);
      // "All my groups", chosen on the board, stays the choice there.
      if (reload.prefer !== undefined || saved !== ALL_GROUPS) saveGroupChoice(id);
    });
    return () => {
      current = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!selected) return undefined;
    let current = true;
    void api<{ group: GroupDetail }>('GET', `groups/${selected}`).then((result) => {
      if (!current) return;
      if (result.ok) setDetail(result.data.group);
      else load(null);
    });
    return () => {
      current = false;
    };
  }, [selected, load, listed]);

  const choose = (id: string) => {
    setSettings(false);
    setPerson(null);
    setSelected(id);
    saveGroupChoice(id);
    setSheet(null);
  };

  const created = (group: MyGroup) => {
    setSheet(null);
    load(group.id);
  };

  if (groups === null) {
    if (error) return <p className="error" role="alert">{t(error)}</p>;
    return (
      <Skeleton>
        <div className="group-bar">
          <Bone shape="pill" />
        </div>
        <GroupDetailBones />
      </Skeleton>
    );
  }

  const joinCard = <JoinCard onJoined={(groupId) => load(groupId)} />;

  if (groups.length === 0 || !selected) {
    return (
      <>
        {joinCard}
        <p className="sub">{t('groups.none')}</p>
        <NewGroupForm onCreated={created} />
      </>
    );
  }

  const current = groups.find((g) => g.id === selected);
  if (person && detail?.id === selected) {
    return <PersonPage member={person} groupName={detail.name} onBack={() => transition('back', () => setPerson(null))} />;
  }
  if (settings && detail?.id === selected) {
    return <GroupSettings key={detail.id} detail={detail} onChanged={load} onBack={() => transition('back', () => setSettings(false))} />;
  }
  return (
    <>
      {joinCard}
      <div className="group-bar">
        <button type="button" className="group-pill" onClick={() => setSheet('switch')} aria-label={t('groups.switch', { name: current?.name ?? '' })}>
          <span>{current?.name}</span>
          <Chevron />
        </button>
        <button type="button" className="round-button" onClick={() => setSheet('new')} aria-label={t('groups.newGroup')}>
          <PlusIcon />
        </button>
      </div>
      {detail?.id !== selected && (
        <Skeleton>
          <GroupDetailBones />
        </Skeleton>
      )}
      {detail?.id === selected && <GroupDetails detail={detail} onOpenSettings={() => transition('forward', () => setSettings(true))} onOpenPerson={(m) => transition('forward', () => setPerson(m))} />}
      {sheet === 'switch' && <GroupSheet groups={groups} selected={selected} onChoose={choose} onClose={() => setSheet(null)} />}
      {sheet === 'new' && (
        <Sheet title={t('groups.newGroup')} onClose={() => setSheet(null)}>
          <NewGroupForm onCreated={created} autoFocus />
        </Sheet>
      )}
    </>
  );
}

function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M2 4l4 4 4-4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M8 2.5v11M2.5 8h11" />
    </svg>
  );
}


/** FR-GROUP-006: the list scrolls, has a search from 7 groups on, and shortens long names. */
function GroupSheet({
  groups,
  selected,
  onChoose,
  onClose,
  allOption = false,
}: {
  readonly groups: readonly MyGroup[];
  readonly selected: string;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  /** FR-GROUP-004: offer "all my groups" too. */
  readonly allOption?: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? groups.filter((g) => g.name.toLocaleLowerCase().includes(needle)) : groups;

  return (
    <Sheet title={t('groups.groups')} onClose={onClose}>
      {groups.length >= SEARCH_FROM && (
        <input className="field" type="search" placeholder={t('groups.search')} aria-label={t('groups.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div className="list group-list">
        {shown.map((g) => (
          <button key={g.id} type="button" className="row" onClick={() => onChoose(g.id)} aria-current={g.id === selected ? 'true' : undefined}>
            <span className="grow">
              <b className="one">{g.name}</b>
              <span className="sub">{g.memberCount === 1 ? t('groups.member') : t('groups.members', { count: g.memberCount })}</span>
            </span>
            <span className="link" aria-hidden="true">
              {g.id === selected ? '✓' : ''}
            </span>
          </button>
        ))}
        {shown.length === 0 && <div className="row sub">{t('groups.noMatch')}</div>}
        {allOption && (
          <button type="button" className="row" onClick={() => onChoose(ALL_GROUPS)} aria-current={selected === ALL_GROUPS ? 'true' : undefined}>
            <span className="grow">
              <b className="one">{t('groups.all')}</b>
              <span className="sub">{t('groups.allHelp')}</span>
            </span>
            <span className="link" aria-hidden="true">
              {selected === ALL_GROUPS ? '✓' : ''}
            </span>
          </button>
        )}
      </div>
    </Sheet>
  );
}

/**
 * NFR-UI-002, FR-GROUP-004: the group switcher at the top of the board and map: one group, or
 * all of the user's groups. The choice is remembered on the device. Hidden without groups.
 */
export function GroupSwitcher({ value, onChange, allowAll }: GroupSwitcherProps) {
  const { t } = useI18n();
  const [groups, setGroups] = useState<readonly MyGroup[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let current = true;
    void api<{ groups: MyGroup[] }>('GET', 'groups')
      .then((result) => current && setGroups(result.ok ? result.data.groups : []))
      .catch(() => current && setGroups([]));
    return () => {
      current = false;
    };
  }, []);

  const shown = useMemo(() => (groups === null ? null : resolveChoice(groups, value ?? loadGroupChoice(), allowAll)), [groups, value, allowAll]);
  useEffect(() => {
    if (shown !== null && shown !== value) onChange(shown);
  }, [shown, value, onChange]);

  if (!groups || groups.length === 0 || shown === null) return null;
  const name = shown === ALL_GROUPS ? t('groups.all') : groups.find((g) => g.id === shown)?.name;
  const choose = (id: string) => {
    saveGroupChoice(id);
    onChange(id);
    setOpen(false);
  };
  return (
    <div className="group-bar">
      <button type="button" className="group-pill" onClick={() => setOpen(true)} aria-label={t('groups.switch', { name: name ?? '' })}>
        <span>{name}</span>
        <Chevron />
      </button>
      {open && <GroupSheet groups={groups} selected={shown} onChoose={choose} onClose={() => setOpen(false)} allOption={allowAll && groups.length > 1} />}
    </div>
  );
}

/** FR-GROUP-005, FR-GROUP-007: the creator names the group and sets its visibility. */
function NewGroupForm({ onCreated, autoFocus = false }: { readonly onCreated: (group: MyGroup) => void; readonly autoFocus?: boolean }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(false);
    const result = await api<{ group: MyGroup }>('POST', 'groups', { name, visibility });
    setBusy(false);
    if (result.ok) {
      setName('');
      onCreated(result.data.group);
    } else setError(true);
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <NameAndVisibility name={name} setName={setName} visibility={visibility} setVisibility={setVisibility} autoFocus={autoFocus} />
      {error && (
        <p className="error" role="alert">
          {t('groups.error')}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {t('groups.create')}
      </button>
    </form>
  );
}

function NameAndVisibility({
  name,
  setName,
  visibility,
  setVisibility,
  autoFocus = false,
}: {
  readonly name: string;
  readonly setName: (name: string) => void;
  readonly visibility: Visibility;
  readonly setVisibility: (visibility: Visibility) => void;
  readonly autoFocus?: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <input className="field" aria-label={t('groups.name')} placeholder={t('groups.name')} maxLength={NAME_MAX} value={name} autoFocus={autoFocus} onChange={(e) => setName(e.target.value)} />
      <select className="field" aria-label={t('groups.visibility')} value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
        {VISIBILITIES.map((v) => (
          <option key={v} value={v}>
            {t(`groups.${v}`)}
          </option>
        ))}
      </select>
      <p className="sub field-help">{t('groups.visibilityHelp')}</p>
    </>
  );
}

/** The group's members (FR-GROUP-003), and the way into its settings. */
function GroupDetails({
  detail,
  onOpenSettings,
  onOpenPerson,
}: {
  readonly detail: GroupDetail;
  readonly onOpenSettings: () => void;
  readonly onOpenPerson: (member: Member) => void;
}) {
  const { t } = useI18n();
  // NFR-UI-003, FR-PROF-001: with a module showing people, members get their dots and a profile.
  const views = usePersonViews();
  return (
    <>
      <div className="list">
        <button type="button" className="row" onClick={onOpenSettings}>
          <GearIcon />
          <span className="grow">{t('groups.openSettings')}</span>
          <span className="sub chevron-right" aria-hidden="true">
            ›
          </span>
        </button>
      </div>
      <div className="list">
        {detail.members.map((m) => {
          const line = (
            <>
              <Avatar user={m} />
              <span className="grow">
                <b className="one">{m.you ? t('groups.you', { name: m.displayName }) : m.displayName}</b>
                {m.role === 'admin' && <span className="sub">{t('groups.admin')}</span>}
                {views && <views.Badge groupId={detail.id} userId={m.id} />}
              </span>
            </>
          );
          return views ? (
            <button key={m.id} type="button" className="row" onClick={() => onOpenPerson(m)}>
              {line}
              <span className="sub chevron-right" aria-hidden="true">
                ›
              </span>
            </button>
          ) : (
            <div key={m.id} className="row">
              {line}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** FR-PROF-001: a member's profile, shown by the module that offers it. */
function PersonPage({ member, groupName, onBack }: { readonly member: Member; readonly groupName: string; readonly onBack: () => void }) {
  const views = usePersonViews();
  if (!views) return null;
  return (
    <div className="settings">
      <NavBar back={{ label: groupName, onClick: onBack }} title={member.displayName} />
      <div className="person-head">
        <Avatar user={member} size="large" />
      </div>
      <views.Profile userId={member.id} />
    </div>
  );
}


function GearIcon() {
  return (
    <span className="row-icon" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </svg>
    </span>
  );
}

/**
 * Settings in grouped rows, as on the iPhone: changes save by themselves. Admins rename the group,
 * change its visibility (FR-GROUP-013, FR-GROUP-007) and grant admin rights (FR-RBAC-002);
 * everyone can leave.
 */
function GroupSettings({
  detail,
  onChanged,
  onBack,
}: {
  readonly detail: GroupDetail;
  readonly onChanged: (prefer?: string | null) => void;
  readonly onBack: () => void;
}) {
  const { t } = useI18n();
  const { ask, dialog } = useConfirm();
  const admin = detail.role === 'admin';
  const [name, setName] = useState(detail.name);
  const [message, setMessage] = useState<{ key: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<{ ok: boolean; data: { error?: string } }>, after: () => void, done?: string) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const result = await action();
    setBusy(false);
    if (result.ok) {
      if (done) setMessage({ key: done, error: false });
      after();
    } else setMessage({ key: result.data.error === 'last_admin' ? 'groups.lastAdmin' : 'groups.error', error: true });
  }

  const change = (body: { name?: string; visibility?: Visibility }) =>
    void run(() => api('PATCH', `groups/${detail.id}`, body), () => onChanged(detail.id), 'groups.saved');
  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed) setName(detail.name);
    else if (trimmed !== detail.name) change({ name: trimmed });
  };
  const setRole = (member: Member, makeAdmin: boolean) =>
    void run(() => api('PUT', `groups/${detail.id}/members/${member.id}/role`, { role: makeAdmin ? 'admin' : 'member' }), () => onChanged(detail.id));
  const removeMember = async (member: Member) => {
    if (await ask({ message: t('groups.confirmRemove', { name: member.displayName, group: detail.name }), confirm: t('groups.remove'), danger: true })) {
      void run(() => api('DELETE', `groups/${detail.id}/members/${member.id}`), () => onChanged(detail.id));
    }
  };
  const leave = async () => {
    if (await ask({ message: t('groups.confirmLeave', { name: detail.name }), confirm: t('groups.leave'), danger: true })) {
      void run(() => api('POST', `groups/${detail.id}/leave`, {}), () => onChanged(null));
    }
  };
  const remove = async () => {
    if (await ask({ message: t('groups.confirmDelete', { name: detail.name }), confirm: t('groups.delete'), danger: true })) {
      void run(() => api('DELETE', `groups/${detail.id}`), () => onChanged(null));
    }
  };

  return (
    <div className="settings">
      {dialog}
      <NavBar back={{ label: t('groups.back'), onClick: onBack }} title={t('groups.settings')} />
      <p className="sub one">{detail.name}</p>

      <p className="section-title">{t('groups.general')}</p>
      <div className="list">
        <label className="row">
          <span>{t('groups.name')}</span>
          {admin ? (
            <input
              className="row-input"
              value={name}
              maxLength={NAME_MAX}
              enterKeyHint="done"
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          ) : (
            <span className="row-value one">{detail.name}</span>
          )}
        </label>
        <label className="row">
          <span className="grow">{t('groups.visibility')}</span>
          <span className="row-value">{t(`groups.${detail.visibility}`)}</span>
          {admin && (
            <>
              <span className="sub chevron-right" aria-hidden="true">
                ›
              </span>
              <select
                className="row-select"
                aria-label={t('groups.visibility')}
                value={detail.visibility}
                disabled={busy}
                onChange={(e) => change({ visibility: e.target.value as Visibility })}
              >
                {VISIBILITIES.map((v) => (
                  <option key={v} value={v}>
                    {t(`groups.${v}`)}
                  </option>
                ))}
              </select>
            </>
          )}
        </label>
      </div>
      <p className="section-footer">{t('groups.visibilityHelp')}</p>

      {message && (
        <p className={message.error ? 'error' : 'sub saved'} role={message.error ? 'alert' : 'status'}>
          {t(message.key)}
        </p>
      )}

      {admin && <InvitationLinks groupId={detail.id} />}

      {admin && (
        <>
          <p className="section-title">{t('groups.membersTitle')}</p>
          <div className="list">
            {detail.members.map((m) => (
              <div key={m.id} className="row">
                <Avatar user={m} />
                <span className="grow one">{m.you ? t('groups.you', { name: m.displayName }) : m.displayName}</span>
                {!m.you && (
                  <button type="button" className="link small danger" disabled={busy} onClick={() => removeMember(m)}>
                    {t('groups.remove')}
                  </button>
                )}
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  aria-label={t('groups.adminOf', { name: m.displayName })}
                  checked={m.role === 'admin'}
                  disabled={busy}
                  onChange={(e) => setRole(m, e.target.checked)}
                />
              </div>
            ))}
          </div>
          <p className="section-footer">{t('groups.adminsHelp')}</p>
        </>
      )}

      <div className="list">
        <button type="button" className="row destructive" disabled={busy} onClick={leave}>
          {t('groups.leave')}
        </button>
      </div>
      {admin && (
        <>
          <div className="list">
            <button type="button" className="row destructive" disabled={busy} onClick={remove}>
              {t('groups.delete')}
            </button>
          </div>
          <p className="section-footer">{t('groups.danger')}</p>
        </>
      )}
    </div>
  );
}

/** FR-AUTH-011: someone signed in opened an invitation link: join with the account they have. */
function JoinCard({ onJoined }: { readonly onJoined: (groupId: string | null) => void }) {
  const { t } = useI18n();
  const [token, setToken] = useState(pendingInvitation);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    void api<{ invitation: InvitationPreview }>('POST', 'groups/invitations/preview', { token }).then((result) => {
      if (!current) return;
      if (result.ok) setPreview(result.data.invitation);
      else if (result.status === 404) {
        clearInvitation();
        setToken(null);
        setExpired(true);
      }
    });
    return () => {
      current = false;
    };
  }, [token]);

  const dismiss = () => {
    clearInvitation();
    setToken(null);
  };
  const join = async () => {
    if (!token || busy) return;
    setBusy(true);
    const result = await api<{ joined: { groupId: string | null } }>('POST', 'groups/invitations/accept', { token });
    setBusy(false);
    clearInvitation();
    setToken(null);
    if (result.ok) onJoined(result.data.joined.groupId);
    else setExpired(true);
  };

  if (expired) {
    return (
      <div className="card join-card" role="alert">
        <p className="sub">{t('groups.invitationExpired')}</p>
        <button type="button" className="link" onClick={() => setExpired(false)}>
          {t('groups.close')}
        </button>
      </div>
    );
  }
  if (!token || !preview) return null;
  return (
    <div className="card join-card" role="region" aria-label={t('groups.invited')}>
      <b>{t('groups.invited')}</b>
      <p className="sub">{preview.groupName ? t('groups.joinGroup', { group: preview.groupName }) : t('groups.joinAdmin')}</p>
      <button type="button" className="primary" disabled={busy} onClick={() => void join()}>
        {preview.groupName ? t('groups.join') : t('groups.becomeAdmin')}
      </button>
      <button type="button" className="link" disabled={busy} onClick={dismiss}>
        {t('groups.notNow')}
      </button>
    </div>
  );
}

interface ActiveLink {
  readonly id: string;
  readonly expiresAt: string;
  readonly uses: number;
}

/** FR-RBAC-005: the admin creates links, shares them, sees who joined, and revokes them. */
function InvitationLinks({ groupId }: { readonly groupId: string }) {
  const { t, language } = useI18n();
  const { ask, dialog } = useConfirm();
  const [links, setLinks] = useState<readonly ActiveLink[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    () => api<{ invitations: ActiveLink[] }>('GET', `groups/${groupId}/invitations`).then((result) => (result.ok ? result.data.invitations : null)),
    [groupId],
  );
  useEffect(() => {
    let current = true;
    void load().then((list) => {
      if (current && list) setLinks(list);
    });
    return () => {
      current = false;
    };
  }, [load]);
  // The buttons stay off until the list is fresh again: otherwise "Revoke" right after "New
  // link" would aim at the link that was just replaced.
  const reload = async () => {
    const list = await load();
    if (list) setLinks(list);
  };

  const date = (iso: string) => new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(new Date(iso));

  // One link per group: a new one replaces the current one, which then stops working.
  const current = links[0];
  const create = async () => {
    if (busy) return;
    if (current && !(await ask({ message: t('groups.confirmNewLink'), confirm: t('groups.replaceLink') }))) return;
    setBusy(true);
    setFailed(false);
    setCopied(false);
    setShowLink(false);
    const result = await api<{ invitation: { token: string } }>('POST', `groups/${groupId}/invitations`, {});
    if (result.ok) {
      // NFR-SEC-022: the token after "#" never reaches the server in an address.
      setFresh(`${window.location.origin}/join#${result.data.invitation.token}`);
      await reload();
    } else setFailed(true);
    setBusy(false);
  };
  // NFR-UX-008: the link is offered as actions; Share only where the device can share.
  const canShare = typeof navigator.share === 'function';
  const share = async (url: string) => {
    try {
      await navigator.share({ url });
    } catch {
      // Cancelled, or not allowed here: Copy is next to it.
    }
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  };
  const revoke = async (id: string) => {
    if (busy || !(await ask({ message: t('groups.confirmRevoke'), confirm: t('groups.revoke'), danger: true }))) return;
    setBusy(true);
    setFailed(false);
    const result = await api('DELETE', `groups/${groupId}/invitations/${id}`);
    if (!result.ok) setFailed(true);
    setFresh(null);
    await reload();
    setBusy(false);
  };

  return (
    <>
      {dialog}
      <p className="section-title">{t('groups.invitations')}</p>
      <div className="list">
        {current && (
          <>
            {fresh && (
              <div className="row fresh-link">
                <div className="invite-actions" role="group" aria-label={t('groups.newLink')}>
                  {canShare && (
                    <button type="button" className="chip" onClick={() => void share(fresh)}>
                      {t('groups.share')}
                    </button>
                  )}
                  <button type="button" className="chip" onClick={() => void copy(fresh)}>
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
                    {fresh}
                  </span>
                )}
                <span role="status" className="sub invite-status">
                  {copied ? t('groups.copied') : ''}
                </span>
              </div>
            )}
            {fresh && showQr && (
              <Sheet title={t('groups.qr')} onClose={() => setShowQr(false)}>
                <div className="qr-box">
                  <QrCode text={fresh} label={t('groups.qrLabel')} />
                  <p className="sub">{t('groups.qrHelp')}</p>
                </div>
              </Sheet>
            )}
            <div className="row">
              <span className="grow">
                <span className="one">{t('groups.linkUntil', { date: date(current.expiresAt) })}</span>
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
        <button type="button" className="row link-row" disabled={busy} onClick={() => void create()}>
          {current ? t('groups.replaceLink') : t('groups.createLink')}
        </button>
      </div>
      {failed && (
        <p className="error" role="alert">
          {t('groups.error')}
        </p>
      )}
      <p className="section-footer">{current && !fresh ? t('groups.linkHidden') : t('groups.inviteHelp')}</p>
    </>
  );
}

/** NFR-UX-003: the settings row and members, while a group loads. */
function GroupDetailBones() {
  return (
    <>
      <div className="list">
        <div className="row">
          <Bone shape="title" />
        </div>
      </div>
      <BoneList count={3} lead="avatar" />
    </>
  );
}
