import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';
import { transition } from '../../core/transition.ts';

type Visibility = 'private' | 'public' | 'on_request';
const VISIBILITIES: readonly Visibility[] = ['private', 'public', 'on_request'];
const NAME_MAX = 40;
/** FR-GROUP-006: a search field from this many groups on. */
const SEARCH_FROM = 7;
const SELECTED_KEY = 'or.group';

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

function savedGroup(): string | null {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

function saveGroup(id: string | null): void {
  try {
    if (id) localStorage.setItem(SELECTED_KEY, id);
    else localStorage.removeItem(SELECTED_KEY);
  } catch {
    // Private mode: the choice is not remembered.
  }
}

/** The Group tab: switch between groups, see the members, create, manage and leave groups. */
export function GroupScreen() {
  const { t } = useI18n();
  const [groups, setGroups] = useState<readonly MyGroup[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [sheet, setSheet] = useState<'switch' | 'new' | null>(null);
  const [settings, setSettings] = useState(false);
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
      const id = pickGroup(result.data.groups, reload.prefer === undefined ? savedGroup() : reload.prefer);
      setGroups(result.data.groups);
      setSelected(id);
      setListed((n) => n + 1);
      saveGroup(id);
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
    setSelected(id);
    saveGroup(id);
    setSheet(null);
  };

  const created = (group: MyGroup) => {
    setSheet(null);
    load(group.id);
  };

  if (groups === null) return error ? <p className="error" role="alert">{t(error)}</p> : null;

  if (groups.length === 0 || !selected) {
    return (
      <>
        <p className="sub">{t('groups.none')}</p>
        <NewGroupForm onCreated={created} />
      </>
    );
  }

  const current = groups.find((g) => g.id === selected);
  if (settings && detail?.id === selected) {
    return <GroupSettings key={detail.id} detail={detail} onChanged={load} onBack={() => transition('back', () => setSettings(false))} />;
  }
  return (
    <>
      <div className="group-bar">
        <button type="button" className="group-pill" onClick={() => setSheet('switch')} aria-label={t('groups.switch', { name: current?.name ?? '' })}>
          <span>{current?.name}</span>
          <Chevron />
        </button>
        <button type="button" className="round-button" onClick={() => setSheet('new')} aria-label={t('groups.newGroup')}>
          <PlusIcon />
        </button>
      </div>
      {detail?.id === selected && <GroupDetails detail={detail} onOpenSettings={() => transition('forward', () => setSettings(true))} />}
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

/** A sheet from the bottom over everything, closed with Done, a tap outside or Escape. */
function Sheet({ title, onClose, children }: { readonly title: string; readonly onClose: () => void; readonly children: ReactNode }) {
  const { t } = useI18n();
  const titleId = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // In <body>, above the tab bar: inside the screen, its animation would confine the overlay.
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-head">
          <b id={titleId}>{title}</b>
          <button type="button" className="link" onClick={onClose}>
            {t('groups.close')}
          </button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}

/** FR-GROUP-006: the list scrolls, has a search from 7 groups on, and shortens long names. */
function GroupSheet({
  groups,
  selected,
  onChoose,
  onClose,
}: {
  readonly groups: readonly MyGroup[];
  readonly selected: string;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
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
      </div>
    </Sheet>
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
function GroupDetails({ detail, onOpenSettings }: { readonly detail: GroupDetail; readonly onOpenSettings: () => void }) {
  const { t } = useI18n();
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
        {detail.members.map((m) => (
          <div key={m.id} className="row">
            <Avatar name={m.displayName} />
            <span className="grow">
              <b className="one">{m.you ? t('groups.you', { name: m.displayName }) : m.displayName}</b>
              {m.role === 'admin' && <span className="sub">{t('groups.admin')}</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function Avatar({ name }: { readonly name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {Array.from(name)[0]?.toLocaleUpperCase()}
    </span>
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
  const leave = () => {
    if (window.confirm(t('groups.confirmLeave', { name: detail.name }))) void run(() => api('POST', `groups/${detail.id}/leave`, {}), () => onChanged(null));
  };
  const remove = () => {
    if (window.confirm(t('groups.confirmDelete', { name: detail.name }))) void run(() => api('DELETE', `groups/${detail.id}`), () => onChanged(null));
  };

  return (
    <div className="settings">
      <button type="button" className="link back" onClick={onBack}>
        ‹ {t('groups.back')}
      </button>
      <h2>{t('groups.settings')}</h2>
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

      {admin && (
        <>
          <p className="section-title">{t('groups.admins')}</p>
          <div className="list">
            {detail.members.map((m) => (
              <label key={m.id} className="row">
                <Avatar name={m.displayName} />
                <span className="grow one">{m.you ? t('groups.you', { name: m.displayName }) : m.displayName}</span>
                <input type="checkbox" role="switch" className="switch" checked={m.role === 'admin'} disabled={busy} onChange={(e) => setRole(m, e.target.checked)} />
              </label>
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
