import { describe, expect, it } from 'vitest';
import { decide, isPermission, type AccessResolver } from './permissions.ts';

const GROUP = '6a1f2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const OTHER = '7b2a3c4d-5e6f-4a70-8b8c-0d1e2f3a4b5c';
const roles: Record<string, { app: string[]; groups: Record<string, string> }> = {
  admin: { app: ['app_admin'], groups: {} },
  groupAdmin: { app: [], groups: { [GROUP]: 'admin' } },
  member: { app: [], groups: { [GROUP]: 'member' } },
  stranger: { app: [], groups: { [OTHER]: 'admin' } },
};
const resolver: AccessResolver = {
  appRoles: async (user) => roles[user]?.app ?? [],
  groupRole: async (user, group) => roles[user]?.groups[group] ?? null,
};

describe('FR-RBAC-001: each permission has an allowed and a denied role', () => {
  it('public: anyone', async () => {
    expect(await decide('public', null, {}, resolver)).toEqual({ allowed: true });
  });

  it('signedIn: any signed-in user; nobody else', async () => {
    expect(await decide('signedIn', 'member', {}, resolver)).toEqual({ allowed: true });
    expect(await decide('signedIn', null, {}, resolver)).toEqual({ allowed: false, status: 401 });
  });

  it('appAdmin: app admins only', async () => {
    expect(await decide('appAdmin', 'admin', {}, resolver)).toEqual({ allowed: true });
    expect(await decide('appAdmin', 'groupAdmin', {}, resolver)).toEqual({ allowed: false, status: 403 });
    expect(await decide('appAdmin', null, {}, resolver)).toEqual({ allowed: false, status: 401 });
  });

  it('group member: members of that group', async () => {
    const p = { group: 'member', param: 'groupId' } as const;
    expect(await decide(p, 'member', { groupId: GROUP }, resolver)).toEqual({ allowed: true });
    expect(await decide(p, 'groupAdmin', { groupId: GROUP.toUpperCase() }, resolver)).toEqual({ allowed: true });
    expect(await decide(p, 'stranger', { groupId: GROUP }, resolver)).toEqual({ allowed: false, status: 404 });
  });

  it('group admin: admins of that group; members get "forbidden"', async () => {
    const p = { group: 'admin', param: 'groupId' } as const;
    expect(await decide(p, 'groupAdmin', { groupId: GROUP }, resolver)).toEqual({ allowed: true });
    expect(await decide(p, 'member', { groupId: GROUP }, resolver)).toEqual({ allowed: false, status: 403 });
  });

  it('gives app admins no access to groups they are not in (FR-GROUP-012)', async () => {
    expect(await decide({ group: 'member', param: 'groupId' }, 'admin', { groupId: GROUP }, resolver)).toEqual({ allowed: false, status: 404 });
  });
});

describe('NFR-SEC-006: guessing an ID reveals nothing', () => {
  it('answers "not found" alike for a group that exists, one that does not, and a malformed ID', async () => {
    const p = { group: 'member', param: 'groupId' } as const;
    const existing = await decide(p, 'stranger', { groupId: GROUP }, resolver);
    const missing = await decide(p, 'stranger', { groupId: '00000000-0000-4000-8000-000000000000' }, resolver);
    const malformed = await decide(p, 'stranger', { groupId: "1' OR '1'='1" }, resolver);
    expect([existing, missing, malformed]).toEqual(Array(3).fill({ allowed: false, status: 404 }));
  });
});

describe('NFR-CORE-SEC: only known permissions are accepted', () => {
  it.each([undefined, null, '', 'everyone', 'admin', { group: 'owner', param: 'id' }, { group: 'member' }, { group: 'member', param: '' }])(
    'refuses %j',
    (value) => expect(isPermission(value)).toBe(false),
  );
});
