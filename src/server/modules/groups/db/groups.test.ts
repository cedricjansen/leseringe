import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../../../../../tests/db.ts';
import { withTransaction } from '../../../core/db/pool.ts';
import { createUser } from '../../auth/index.ts';
import {
  addMembership,
  createGroup,
  findGroup,
  findMembership,
  guardLastAdmin,
  LastGroupAdminError,
  listMemberships,
  membershipsOfUser,
  removeMembership,
  setMemberRole,
  setVisibility,
} from './groups.ts';

let database: Awaited<ReturnType<typeof testDatabase>>;
beforeAll(async () => {
  database = await testDatabase();
});
afterAll(async () => {
  await database.drop();
});

const user = (name = 'User') => createUser(database.pool, { displayName: name });

describe('FR-GROUP-007: every group stores a visibility', () => {
  it('is private by default', async () => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'Family', creatorId: creator.id });
    expect(group.visibility).toBe('private');
    expect((await findGroup(database.pool, group.id))?.visibility).toBe('private');
  });

  it.each(['public', 'on_request'] as const)('saves %s when the creator sets it', async (visibility) => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'Readers', creatorId: creator.id, visibility });
    expect((await findGroup(database.pool, group.id))?.visibility).toBe(visibility);
  });

  it('can be changed and refuses unknown values', async () => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'Club', creatorId: creator.id });
    await setVisibility(database.pool, group.id, 'public');
    expect((await findGroup(database.pool, group.id))?.visibility).toBe('public');
    await expect(setVisibility(database.pool, group.id, 'secret' as never)).rejects.toThrow(/check constraint/);
  });

  it('keeps group names to 1 to 40 trimmed characters', async () => {
    const creator = await user();
    for (const name of ['', ' padded', 'x'.repeat(41)]) {
      await expect(createGroup(database.pool, { name, creatorId: creator.id })).rejects.toThrow(/check constraint/);
    }
    expect((await createGroup(database.pool, { name: 'x'.repeat(40), creatorId: creator.id })).group.name).toHaveLength(40);
  });
});

describe('FR-GROUP-008: memberships record how they were created and their state', () => {
  it('records the creator, a link, a direct join and a request', async () => {
    const [creator, viaLink, direct, requester] = await Promise.all([user(), user(), user(), user()]);
    const { group, membership } = await createGroup(database.pool, { name: 'Family', creatorId: creator.id });
    expect(membership).toMatchObject({ joinedVia: 'creator', state: 'active', role: 'admin' });

    await addMembership(database.pool, { groupId: group.id, userId: viaLink.id, joinedVia: 'link' });
    await addMembership(database.pool, { groupId: group.id, userId: direct.id, joinedVia: 'direct' });
    await addMembership(database.pool, { groupId: group.id, userId: requester.id, joinedVia: 'request', state: 'requested' });

    const byUser = new Map((await listMemberships(database.pool, group.id)).map((m) => [m.userId, m]));
    expect(byUser.get(viaLink.id)).toMatchObject({ joinedVia: 'link', state: 'active', role: 'member' });
    expect(byUser.get(direct.id)).toMatchObject({ joinedVia: 'direct', state: 'active' });
    expect(byUser.get(requester.id)).toMatchObject({ joinedVia: 'request', state: 'requested' });
  });

  it('allows one membership per user and group', async () => {
    const [creator, member] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await addMembership(database.pool, { groupId: group.id, userId: member.id, joinedVia: 'link' });
    await expect(addMembership(database.pool, { groupId: group.id, userId: member.id, joinedVia: 'direct' })).rejects.toThrow(
      /duplicate key/,
    );
  });

  it('never makes a pending request an admin', async () => {
    const [creator, requester] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await expect(
      addMembership(database.pool, { groupId: group.id, userId: requester.id, joinedVia: 'request', state: 'requested', role: 'admin' }),
    ).rejects.toThrow(/admin_is_active/);
  });

  it('lets a user belong to several groups', async () => {
    const [a, b, member] = await Promise.all([user(), user(), user()]);
    const first = await createGroup(database.pool, { name: 'One', creatorId: a.id });
    const second = await createGroup(database.pool, { name: 'Two', creatorId: b.id });
    await addMembership(database.pool, { groupId: first.group.id, userId: member.id, joinedVia: 'link' });
    await addMembership(database.pool, { groupId: second.group.id, userId: member.id, joinedVia: 'link' });
    expect((await membershipsOfUser(database.pool, member.id)).map((m) => m.groupId).sort()).toEqual(
      [first.group.id, second.group.id].sort(),
    );
  });
});

describe('FR-RBAC-002: roles app admin, group admin, member; a group keeps an admin', () => {
  it('has exactly the group roles admin and member', async () => {
    const roles = await database.pool.query<{ name: string }>('SELECT name FROM group_roles ORDER BY name');
    expect(roles.rows.map((r) => r.name)).toEqual(['admin', 'member']);
    const appRoles = await database.pool.query<{ name: string }>('SELECT name FROM app_roles');
    expect(appRoles.rows.map((r) => r.name)).toContain('app_admin');
  });

  it('refuses to remove the last group admin', async () => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await expect(removeMembership(database.pool, group.id, creator.id)).rejects.toThrow(LastGroupAdminError);
    expect(await findMembership(database.pool, group.id, creator.id)).toBeDefined();
  });

  it('refuses to make the last group admin a member', async () => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await expect(setMemberRole(database.pool, group.id, creator.id, 'member')).rejects.toThrow(LastGroupAdminError);
    expect((await findMembership(database.pool, group.id, creator.id))?.role).toBe('admin');
  });

  it('allows removing an admin when another admin remains', async () => {
    const [creator, second] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await addMembership(database.pool, { groupId: group.id, userId: second.id, joinedVia: 'link' });
    await setMemberRole(database.pool, group.id, second.id, 'admin');
    await removeMembership(database.pool, group.id, creator.id);
    expect((await listMemberships(database.pool, group.id)).map((m) => [m.userId, m.role])).toEqual([[second.id, 'admin']]);
  });

  it('allows handing over admin rights in one transaction', async () => {
    const [creator, heir] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await addMembership(database.pool, { groupId: group.id, userId: heir.id, joinedVia: 'link' });
    await withTransaction(database.pool, async (tx) => {
      await setMemberRole(tx, group.id, creator.id, 'member');
      await setMemberRole(tx, group.id, heir.id, 'admin');
    });
    expect((await findMembership(database.pool, group.id, heir.id))?.role).toBe('admin');
  });

  it('refuses a transaction that ends without an admin', async () => {
    const [creator, member] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await addMembership(database.pool, { groupId: group.id, userId: member.id, joinedVia: 'link' });
    await expect(
      guardLastAdmin(() =>
        withTransaction(database.pool, async (tx) => {
          await tx.query('DELETE FROM memberships WHERE group_id = $1 AND user_id = $2', [group.id, creator.id]);
        }),
      ),
    ).rejects.toThrow(LastGroupAdminError);
    expect((await findMembership(database.pool, group.id, creator.id))?.role).toBe('admin');
  });

  it('refuses a group created without an admin', async () => {
    const creator = await user();
    await expect(
      guardLastAdmin(() =>
        database.pool.query("INSERT INTO groups (name, created_by) VALUES ('Orphan', $1)", [creator.id]),
      ),
    ).rejects.toThrow(LastGroupAdminError);
  });

  it('refuses deleting the account of a group\'s last admin, but allows deleting the group', async () => {
    const creator = await user();
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await expect(guardLastAdmin(() => database.pool.query('DELETE FROM users WHERE id = $1', [creator.id]))).rejects.toThrow(
      LastGroupAdminError,
    );
    await database.pool.query('DELETE FROM groups WHERE id = $1', [group.id]);
    expect(await listMemberships(database.pool, group.id)).toEqual([]);
  });

  it('refuses unknown group roles', async () => {
    const [creator, member] = await Promise.all([user(), user()]);
    const { group } = await createGroup(database.pool, { name: 'G', creatorId: creator.id });
    await expect(addMembership(database.pool, { groupId: group.id, userId: member.id, joinedVia: 'link', role: 'owner' })).rejects.toThrow(
      /foreign key/,
    );
  });
});

describe('NFR-SEC-005: values are passed as parameters', () => {
  it('stores SQL in a group name as plain text', async () => {
    const creator = await user();
    const name = "G'); DROP TABLE groups;--";
    const { group } = await createGroup(database.pool, { name, creatorId: creator.id });
    expect((await findGroup(database.pool, group.id))?.name).toBe(name);
    expect(await findGroup(database.pool, "' OR '1'='1")).toBeUndefined();
    expect(await findMembership(database.pool, group.id, "' OR '1'='1")).toBeUndefined();
  });
});
