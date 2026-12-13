import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { api } from '../../core/api.ts';
import { useI18n } from '../../core/i18n.ts';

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
  const [sheet, setSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each reload asks for the list again, and then shows the preferred group if still there.
  const [reload, setReload] = useState<{ prefer: string | null | undefined }>({ prefer: undefined });
  const load = useCallback((prefer?: string | null) => setReload({ prefer }), []);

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
  }, [selected, load, reload]);

  const choose = (id: string) => {
    setSelected(id);
    saveGroup(id);
    setSheet(false);
  };

  const created = (group: MyGroup) => {
    setSheet(false);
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
  return (
    <>
      <button type="button" className="group-pill" onClick={() => setSheet(true)} aria-label={t('groups.switch', { name: current?.name ?? '' })}>
        <span>{current?.name}</span>
        <Chevron />
      </button>
      {detail?.id === selected && <GroupDetails key={detail.id} detail={detail} onChanged={load} />}
      {sheet && <GroupSheet groups={groups} selected={selected} onChoose={choose} onCreated={created} onClose={() => setSheet(false)} />}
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

/** FR-GROUP-006: the list scrolls, has a search from 7 groups on, and shortens long names. */
function GroupSheet({
  groups,
  selected,
  onChoose,
  onCreated,
  onClose,
}: {
  readonly groups: readonly MyGroup[];
  readonly selected: string;
  readonly onChoose: (id: string) => void;
  readonly onCreated: (group: MyGroup) => void;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const titleId = useId();
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? groups.filter((g) => g.name.toLocaleLowerCase().includes(needle)) : groups;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-head">
          <b id={titleId}>{t('groups.groups')}</b>
          <button type="button" className="link" onClick={onClose}>
            {t('groups.close')}
          </button>
        </div>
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
        <h2>{t('groups.newGroup')}</h2>
        <NewGroupForm onCreated={onCreated} />
      </div>
    </>
  );
}

/** FR-GROUP-005, FR-GROUP-007: the creator names the group and sets its visibility. */
function NewGroupForm({ onCreated }: { readonly onCreated: (group: MyGroup) => void }) {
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
      <NameAndVisibility name={name} setName={setName} visibility={visibility} setVisibility={setVisibility} />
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
}: {
  readonly name: string;
  readonly setName: (name: string) => void;
  readonly visibility: Visibility;
  readonly setVisibility: (visibility: Visibility) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <input className="field" aria-label={t('groups.name')} placeholder={t('groups.name')} maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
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

/** Members (FR-GROUP-003), and for admins the settings (FR-GROUP-013, FR-RBAC-002); leaving for all. */
function GroupDetails({ detail, onChanged }: { readonly detail: GroupDetail; readonly onChanged: (prefer?: string | null) => void }) {
  const { t } = useI18n();
  const admin = detail.role === 'admin';
  const [name, setName] = useState(detail.name);
  const [visibility, setVisibility] = useState(detail.visibility);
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

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(() => api('PATCH', `groups/${detail.id}`, { name, visibility }), () => onChanged(detail.id), 'groups.saved');
  };
  const setRole = (member: Member, role: 'admin' | 'member') =>
    void run(() => api('PUT', `groups/${detail.id}/members/${member.id}/role`, { role }), () => onChanged(detail.id));
  const leave = () => {
    if (window.confirm(t('groups.confirmLeave', { name: detail.name }))) void run(() => api('POST', `groups/${detail.id}/leave`, {}), () => onChanged(null));
  };
  const remove = () => {
    if (window.confirm(t('groups.confirmDelete', { name: detail.name }))) void run(() => api('DELETE', `groups/${detail.id}`), () => onChanged(null));
  };

  return (
    <>
      <div className="list">
        {detail.members.map((m) => (
          <div key={m.id} className="row">
            <span className="avatar" aria-hidden="true">
              {Array.from(m.displayName)[0]?.toLocaleUpperCase()}
            </span>
            <span className="grow">
              <b className="one">{m.you ? t('groups.you', { name: m.displayName }) : m.displayName}</b>
              {m.role === 'admin' && <span className="sub">{t('groups.admin')}</span>}
            </span>
            {admin && !m.you && (
              <button type="button" className="link small" disabled={busy} onClick={() => setRole(m, m.role === 'admin' ? 'member' : 'admin')}>
                {m.role === 'admin' ? t('groups.makeMember') : t('groups.makeAdmin')}
              </button>
            )}
          </div>
        ))}
      </div>

      {message && (
        <p className={message.error ? 'error' : 'sub'} role={message.error ? 'alert' : 'status'}>
          {t(message.key)}
        </p>
      )}

      {admin && (
        <form onSubmit={save} noValidate>
          <h2>{t('groups.settings')}</h2>
          <NameAndVisibility name={name} setName={setName} visibility={visibility} setVisibility={setVisibility} />
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            {t('groups.save')}
          </button>
        </form>
      )}

      <div className="list">
        <button type="button" className="row destructive" disabled={busy} onClick={leave}>
          {t('groups.leave')}
        </button>
        {admin && (
          <button type="button" className="row destructive" disabled={busy} onClick={remove}>
            {t('groups.delete')}
          </button>
        )}
      </div>
    </>
  );
}
