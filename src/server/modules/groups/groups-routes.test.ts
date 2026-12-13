import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOrigin, testIdentify, testOptions } from '../../../../tests/app-options.ts';
import { testDatabase } from '../../../../tests/db.ts';
import { accessResolver } from '../../access.ts';
import { buildApp } from '../../core/app.ts';
import type { AuditEvent } from '../../core/audit.ts';
import { parseConfig } from '../../core/config.ts';
import { createLogger } from '../../core/log.ts';
import { registry } from '../../registry.ts';
import { createUser } from '../auth/index.ts';
import { addMembership } from './index.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
let app: FastifyInstance;
let events: AuditEvent[] = [];
const logLines: string[] = [];

beforeAll(async () => {
  database = await testDatabase();
  app = await buildApp({
    ...testOptions(),
    db: database.pool,
    access: accessResolver(database.pool),
    identify: testIdentify,
    config: parseConfig('modules: {}', registry),
    registry,
    version: '1.0.0-abcdef0',
    audit: { record: async (event) => void events.push(event) },
    logger: createLogger((line) => logLines.push(line)),
  });
});
afterAll(async () => {
  await app.close();
  await database.drop();
});
beforeEach(() => {
  events = [];
});

const person = async (name = 'Reader') => (await createUser(database.pool, { displayName: name })).id;

function call(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, user: string | null, payload?: object) {
  return app.inject({
    method,
    url: `/api/groups${url}`,
    headers: { ...sameOrigin, ...(user ? { 'x-test-user': user } : {}) },
    ...(payload ? { payload } : {}),
  });
}

async function newGroup(admin: string, name = 'Sunday Readers', visibility?: string) {
  const response = await call('POST', '/', admin, { name, ...(visibility ? { visibility } : {}) });
  expect(response.statusCode).toBe(201);
  return response.json<{ group: { id: string; name: string; visibility: string; role: string } }>().group;
}

async function join(groupId: string, userId: string) {
  await addMembership(database.pool, { groupId, userId, joinedVia: 'link' });
}

describe('FR-RBAC-003, FR-GROUP-005: anyone signed in creates and names a group, and becomes its admin', () => {
  it('creates a private group by default, with the creator as admin', async () => {
    const me = await person();
    const group = await newGroup(me, '  Book   Club  ');
    expect(group).toMatchObject({ name: 'Book Club', visibility: 'private', role: 'admin' });
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'groups.create', result: 'allowed' }));
  });

  it('saves the visibility the creator chooses (FR-GROUP-007)', async () => {
    const group = await newGroup(await person(), 'Open', 'on_request');
    expect(group.visibility).toBe('on_request');
  });

  it('takes 1 to 40 characters after trimming', async () => {
    const me = await person();
    for (const name of ['   ', 'x'.repeat(41), '']) expect((await call('POST', '/', me, { name })).statusCode).toBe(400);
    expect((await call('POST', '/', me, { name: 'x'.repeat(40) })).statusCode).toBe(201);
  });

  it('is refused when not signed in', async () => {
    expect((await call('POST', '/', null, { name: 'Nope' })).statusCode).toBe(401);
  });
});

describe('FR-GROUP-002: a user belongs to several groups', () => {
  it('lists all of them, each with the own role and the member count', async () => {
    const me = await person();
    const other = await person();
    const mine = await newGroup(me, 'Zebra readers');
    const theirs = await newGroup(other, 'Alpha club');
    await join(theirs.id, me);
    const list = (await call('GET', '/', me)).json<{ groups: { id: string; role: string; memberCount: number }[] }>().groups;
    expect(list.map((g) => [g.id, g.role, g.memberCount])).toEqual([
      [theirs.id, 'member', 2],
      [mine.id, 'admin', 1],
    ]);
  });
});

describe('FR-GROUP-001, FR-GROUP-003, FR-GROUP-012: groups are isolated from each other', () => {
  it('shows members only to members; others get "not found", for public groups too', async () => {
    const admin = await person('Ada');
    const member = await person('Bo');
    const outsider = await person('Cy');
    const group = await newGroup(admin, 'Public readers', 'public');
    await join(group.id, member);
    const seen = await call('GET', `/${group.id}`, member);
    expect(seen.statusCode).toBe(200);
    expect(seen.json<{ group: { members: { displayName: string; role: string }[] } }>().group.members.map((m) => [m.displayName, m.role])).toEqual([
      ['Ada', 'admin'],
      ['Bo', 'member'],
    ]);
    const hidden = await call('GET', `/${group.id}`, outsider);
    const missing = await call('GET', '/00000000-0000-4000-8000-000000000000', outsider);
    expect([hidden.statusCode, hidden.body]).toEqual([missing.statusCode, missing.body]);
    expect(hidden.statusCode).toBe(404);
    expect((await call('GET', '/', outsider)).json<{ groups: unknown[] }>().groups).toEqual([]);
  });
});

describe('FR-GROUP-013, FR-RBAC-001: the admin renames, changes visibility and deletes', () => {
  it('lets the admin rename and change visibility; a member gets "forbidden", an outsider "not found"', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    expect((await call('PATCH', `/${group.id}`, member, { name: 'Mine now' })).statusCode).toBe(403);
    expect((await call('PATCH', `/${group.id}`, await person(), { name: 'Mine now' })).statusCode).toBe(404);
    expect((await call('PATCH', `/${group.id}`, admin, { name: 'Renamed', visibility: 'public' })).statusCode).toBe(204);
    expect((await call('GET', `/${group.id}`, member)).json<{ group: object }>().group).toMatchObject({ name: 'Renamed', visibility: 'public' });
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'groups.update', targetId: group.id }));
    expect((await call('PATCH', `/${group.id}`, admin, {})).statusCode).toBe(400);
  });

  it('lets only the admin delete the group, which ends all memberships', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    expect((await call('DELETE', `/${group.id}`, member)).statusCode).toBe(403);
    expect((await call('DELETE', `/${group.id}`, admin)).statusCode).toBe(204);
    expect((await call('GET', `/${group.id}`, member)).statusCode).toBe(404);
    expect((await call('GET', '/', member)).json<{ groups: unknown[] }>().groups).toEqual([]);
  });
});

describe('FR-GROUP-013, FR-RBAC-002: leaving, and handing over admin rights', () => {
  it('lets a member leave', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    expect((await call('POST', `/${group.id}/leave`, member, {})).statusCode).toBe(204);
    expect((await call('GET', `/${group.id}`, member)).statusCode).toBe(404);
    expect((await call('POST', `/${group.id}/leave`, member, {})).statusCode).toBe(404);
  });

  it('refuses to let the last admin leave until another member is admin', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    const refused = await call('POST', `/${group.id}/leave`, admin, {});
    expect([refused.statusCode, refused.json()]).toEqual([409, { error: 'last_admin' }]);
    expect((await call('PUT', `/${group.id}/members/${member}/role`, admin, { role: 'admin' })).statusCode).toBe(204);
    expect((await call('POST', `/${group.id}/leave`, admin, {})).statusCode).toBe(204);
    expect((await call('GET', `/${group.id}`, member)).json<{ group: { role: string } }>().group.role).toBe('admin');
  });

  it('never takes the role from the last admin, and only admins change roles', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    expect((await call('PUT', `/${group.id}/members/${admin}/role`, admin, { role: 'member' })).statusCode).toBe(409);
    expect((await call('PUT', `/${group.id}/members/${admin}/role`, member, { role: 'member' })).statusCode).toBe(403);
    expect((await call('PUT', `/${group.id}/members/${await person()}/role`, admin, { role: 'admin' })).statusCode).toBe(404);
  });
});

async function newLink(groupId: string, admin: string) {
  const response = await call('POST', `/${groupId}/invitations`, admin, {});
  expect(response.statusCode).toBe(201);
  return response.json<{ invitation: { id: string; token: string; expiresAt: string } }>().invitation;
}

describe('FR-RBAC-005: invitation links', () => {
  it('lets only the admin create one; members get "forbidden", outsiders "not found"', async () => {
    const admin = await person();
    const member = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    expect((await call('POST', `/${group.id}/invitations`, member, {})).statusCode).toBe(403);
    expect((await call('POST', `/${group.id}/invitations`, await person(), {})).statusCode).toBe(404);
    const link = await newLink(group.id, admin);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Expires after 7 days.
    const days = (new Date(link.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'groups.invitation_create', targetId: group.id }));
  });

  it('stores only a hash of the token (NFR-SEC-016) and keeps it out of the logs (NFR-SEC-022)', async () => {
    const admin = await person();
    const group = await newGroup(admin);
    const link = await newLink(group.id, admin);
    await call('POST', '/invitations/preview', null, { token: link.token });
    const stored = await database.pool.query<{ token_hash: string }>('SELECT token_hash FROM invitations WHERE id = $1', [link.id]);
    expect(stored.rows[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored.rows)).not.toContain(link.token);
    expect(logLines.join('\n')).not.toContain(link.token);
  });

  it('shows the group name to whoever has the link, and nothing for a wrong one', async () => {
    const admin = await person();
    const group = await newGroup(admin, 'Family');
    const link = await newLink(group.id, admin);
    expect((await call('POST', '/invitations/preview', null, { token: link.token })).json()).toEqual({ invitation: { groupName: 'Family', admin: false } });
    const wrong = await call('POST', '/invitations/preview', null, { token: 'B'.repeat(43) });
    expect([wrong.statusCode, wrong.json()]).toEqual([404, { error: 'invitation_invalid' }]);
  });

  it('works for several people; an existing user joins with their account (FR-AUTH-011)', async () => {
    const admin = await person();
    const group = await newGroup(admin);
    const link = await newLink(group.id, admin);
    const [first, second] = [await person('First'), await person('Second')];
    for (const user of [first, second]) {
      const response = await call('POST', '/invitations/accept', user, { token: link.token });
      expect(response.json()).toEqual({ joined: { groupId: group.id, groupName: 'Sunday Readers', admin: false } });
    }
    const members = (await call('GET', `/${group.id}`, admin)).json<{ group: { members: { id: string }[] } }>().group.members;
    expect(members.map((m) => m.id).sort()).toEqual([admin, first, second].sort());
    // Joining again changes nothing, and no second account exists.
    expect((await call('POST', '/invitations/accept', first, { token: link.token })).statusCode).toBe(200);
    expect((await call('GET', `/${group.id}`, admin)).json<{ group: { members: unknown[] } }>().group.members).toHaveLength(3);
    expect((await call('GET', '/invitations/accept', first)).statusCode).toBe(404);
    expect((await call('POST', '/invitations/accept', null, { token: link.token })).statusCode).toBe(401);
  });

  it('lists the links that still work, and a revoked one stops working at once', async () => {
    const admin = await person();
    const group = await newGroup(admin);
    const link = await newLink(group.id, admin);
    const listed = (await call('GET', `/${group.id}/invitations`, admin)).json<{ invitations: { id: string; uses: number }[] }>().invitations;
    expect(listed.map((i) => [i.id, i.uses])).toEqual([[link.id, 0]]);
    expect((await call('DELETE', `/${group.id}/invitations/${link.id}`, admin)).statusCode).toBe(204);
    expect((await call('POST', '/invitations/accept', await person(), { token: link.token })).statusCode).toBe(404);
    expect((await call('GET', `/${group.id}/invitations`, admin)).json<{ invitations: unknown[] }>().invitations).toEqual([]);
    // Another group's admin cannot revoke it.
    const other = await person();
    const otherGroup = await newGroup(other);
    const theirs = await newLink(otherGroup.id, other);
    expect((await call('DELETE', `/${group.id}/invitations/${theirs.id}`, admin)).statusCode).toBe(404);
    expect((await call('POST', '/invitations/preview', null, { token: theirs.token })).statusCode).toBe(200);
  });

  it('keeps one link per group: a new one replaces the old, which stops working', async () => {
    const admin = await person();
    const group = await newGroup(admin);
    const first = await newLink(group.id, admin);
    const second = await newLink(group.id, admin);
    const listed = (await call('GET', `/${group.id}/invitations`, admin)).json<{ invitations: { id: string }[] }>().invitations;
    expect(listed.map((i) => i.id)).toEqual([second.id]);
    expect((await call('POST', '/invitations/preview', null, { token: first.token })).statusCode).toBe(404);
    expect((await call('POST', '/invitations/preview', null, { token: second.token })).statusCode).toBe(200);
  });

  it('stops working after 7 days', async () => {
    const admin = await person();
    const group = await newGroup(admin);
    const link = await newLink(group.id, admin);
    await database.pool.query("UPDATE invitations SET expires_at = now() - interval '1 second' WHERE id = $1", [link.id]);
    expect((await call('POST', '/invitations/accept', await person(), { token: link.token })).statusCode).toBe(404);
  });
});

describe('FR-RBAC-005: the admin removes members', () => {
  it('removes a member; members get "forbidden"; nobody removes themselves this way', async () => {
    const admin = await person();
    const member = await person();
    const other = await person();
    const group = await newGroup(admin);
    await join(group.id, member);
    await join(group.id, other);
    expect((await call('DELETE', `/${group.id}/members/${other}`, member)).statusCode).toBe(403);
    expect((await call('DELETE', `/${group.id}/members/${admin}`, admin)).statusCode).toBe(400);
    expect((await call('DELETE', `/${group.id}/members/${other}`, admin)).statusCode).toBe(204);
    await vi.waitFor(() => expect(events.at(-1)).toMatchObject({ action: 'groups.member_remove', targetId: group.id }));
    expect((await call('GET', `/${group.id}`, other)).statusCode).toBe(404);
    expect((await call('DELETE', `/${group.id}/members/${other}`, admin)).statusCode).toBe(404);
  });
});
